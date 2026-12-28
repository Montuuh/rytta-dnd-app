import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Loader,
  Menu,
  Paper,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  useComputedColorScheme,
} from '@mantine/core'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  ConnectionMode,
  useNodesState,
  useReactFlow,
  getViewportForBounds,
  type Connection,
  type Edge,
  type NodeMouseHandler,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import {
  Check,
  Crosshair,
  Ellipsis,
  Eye,
  EyeOff,
  Maximize,
  Minus,
  NotebookPen,
  Pencil,
  Plus,
  Redo2,
  Search,
  LayoutGrid,
  Merge,
  ListFilter,
  Spline,
  Flag,
  StickyNote,
  Undo2,
  UserPlus,
  Users,
  Image as ImageIcon,
  X,
} from 'lucide-react'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { keepingOverlays } from '@/shared/ui/use-back-to-close'
import { focusLost } from '@/shared/ui/focus-lost'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone, useWide } from '@/shared/ui/use-viewport'
import { useChronicleAccess, useChronicles } from '../api'
import type { Chronicle, Person, PersonKind } from '../domain/chronicle'
import {
  clearSpot,
  emptyArea,
  factionColours,
  factionFrames,
  areaId,
  foldThreads,
  framesCross,
  homesAt,
  looseArea,
  looseAreaId,
  type Area,
  type MemberState,
} from '../domain/faction-map'
import { inheritedThreads } from '../domain/factions'
import { castOfCharacter, newsAt, partyFaction, partyPeople, type News } from '../domain/around'
import {
  conversionOps,
  draftsOf,
  findConversion,
  groupEntries,
  groupOps,
  type BatchOp,
} from '../domain/faction-convert'
import { AroundPerson } from './around-person'
import { ConvertDialog, ConvertNotice } from './convert-dialog'
import { CrossedNotice } from './crossed-notice'
import { NewsLine } from './thread-news'
import { useOwnCharacter } from './use-own-character'
import { SheetHold, useSheetHolds } from './sheet-hold'
import { centreZoneId, orbitLayout, partyZoneId, type OrbitPerson } from '../domain/orbit-layout'
import {
  changedByOthers,
  freeSpotNear,
  inZone,
  palette,
  personMatches,
  playerMap,
  plotDraft,
  plotArea,
  plotsAt,
  tenth,
  threadMoment,
  zoneBundles,
  type ArrangePayload,
  type Plot,
  type Point,
  type Thread,
  type ThreadMap,
} from '../domain/threads'
import { useChronicleBatch, useThreadMap, useThreadWrites } from '../threads-api'
import { noticeShown, noticesRoot, useUndoNotice } from './feedback'
import { ZoneRing } from './zone-ring'
import { EpisodeStepper } from './episode-stepper'
import { useMapActions, type MapActions } from './map-actions'
import { Monogram } from './monogram'
import { NewPerson } from './new-person'
import { PersonCard } from './person-card'
import {
  MapContext,
  allLayers,
  emptyCount,
  useMapView,
  monogramSize,
  type Layers,
  type MapView,
  type PanelKind,
  type PanelTarget,
  type ZoneCount,
} from './thread-context'
import { ThreadList } from './thread-list'
import { LineSample } from './thread-look'
import type { BundleEdge, MapNode, ThreadEdge, LinkEdge } from './thread-nodes'
import { ConnectDialog, NewElementEditor, PanelFor, PersonLead } from './thread-panels'
import { PlotList } from './thread-plots'
import { PeekSheet, peekShare } from './peek-sheet'
import { edgeTypes, nodeTypes } from './thread-types'
import { useMapSaveFailed, zoneCountWords } from './thread-words'
import { useNoticeClearance } from './use-notice-clearance'
import {
  apart,
  bannerRise,
  bestFit,
  clearOf,
  facesReady,
  manyCards,
  pack,
  sidewaysOf,
} from './fit-view'
import './threads.css'

/** A person node's width on the map, in map units; the mark sits centred at its top. */
const personWidth = 132
/** RYT-239: a faction's banner, in map units; it hangs from its frame's top edge. */
const factionWidth = 200
const bannerDrop = 24
/** The factions a reader keeps folded on this device, per campaign. */
const foldKey = (campaignId: string) => `rytta.threads.folded.${campaignId}`
function readFolded(campaignId: string) {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(foldKey(campaignId)) ?? '[]')
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set<string>()
  }
}
function writeFolded(campaignId: string, folded: Set<string>) {
  try {
    localStorage.setItem(foldKey(campaignId), JSON.stringify([...folded]))
  } catch {
    // A browser that keeps nothing just forgets the fold.
  }
}
/** H1 D: below this zoom the zones are cards; a little above it they open again. */
// Names read from about 0.45 on, the zoom a card opens at.
const farIn = 0.38
const farOut = 0.42
/** Fitting never goes further out than this, so a compact map reads when it opens. */
const fitMinZoom = 0.3
/** With zones, far away they read as cards: a whole orbit of zones may fit further out. */
const cardsMinZoom = 0.2
/** Tooltips are for pointers that hover; on touch they stick after a tap (m4). */
const hovers = () => window.matchMedia('(hover: hover)').matches
/** A view change animates for `ms`, or jumps when the reader asked for reduced motion. */
const glide = (ms: number) =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms
const panelKinds: PanelKind[] = ['person', 'thread', 'kind', 'sticky', 'plot']
/** The floating toolbar's height on wide screens, as last measured (larger with larger text). */
const toolbarHeight = (board: HTMLElement | null) =>
  board?.querySelector<HTMLElement>(':scope > .thr-toolbar')?.offsetHeight ?? 72
/** Narrower than this, the plots column and a side panel leave no map between them. */
const sideBySide = 1100
/** The map's own pane: the frame less the off-map row at its foot. */
const paneOf = (board: HTMLElement | null) =>
  (
    board?.querySelector('.thr-canvas') ?? board?.querySelector('.thr-frame')
  )?.getBoundingClientRect()
/** What a fit keeps clear: an open column and panel (`sides`), the zoom buttons on the map's left
 * (`besideZoom`), and edges of about `margin` px. */
type FitClear = { sides: boolean; besideZoom: boolean; margin: number }
const fitUsual: FitClear = { sides: true, besideZoom: true, margin: 48 }
// Fitting leaves room for what floats over the map: the toolbar on wide screens, the banner on
// others, and, with `sides`, an open plots column or side panel while they leave at least half the
// map (on a tablet a panel would squeeze the whole story into a strip beside it). In px.
const fitRoom = (
  wide: boolean,
  board: HTMLElement | null,
  { sides, besideZoom, margin }: FitClear = fitUsual,
) => {
  const shown = (selector: string) =>
    [...(board?.querySelectorAll(selector) ?? [])]
      .map((node) => node.getBoundingClientRect())
      .find((box) => box.width > 0)
  const room = paneOf(board)
  const column = shown('.thr-plots-col')
  const panel = shown('.thr-frame > .thr-panel')
  // The zoom buttons stand beside the column, at the map's left edge without it.
  const zoom = shown('.thr-zoom')
  const aside = sides && room && column ? column.right - room.left + 24 : 0
  // Beside an ignored column the zoom buttons float over it, so only a kept column pushes them.
  const pastZoom =
    besideZoom && room && zoom && (sides || !column) ? zoom.right - room.left + 24 : 0
  let left = Math.max(aside, pastZoom)
  let right = sides && room && panel ? room.right - panel.left + 24 : 0
  // The panel gives way first, then the column.
  if (room && room.width - left - right < room.width / 2) right = 0
  if (room && room.width - left < room.width / 2) left = 0
  const edge = Math.max(16, margin - 16)
  return wide
    ? {
        top: toolbarHeight(board) + margin / 2,
        right: Math.max(margin, right),
        bottom: margin,
        left: Math.max(margin, left),
      }
    : {
        top: margin + 24,
        right: Math.max(edge, right),
        bottom: margin + 24,
        left: Math.max(edge, left),
      }
}
const px = (room: ReturnType<typeof fitRoom>) =>
  ({
    top: `${room.top}px`,
    right: `${room.right}px`,
    bottom: `${room.bottom}px`,
    left: `${room.left}px`,
  }) as const
/** RYT-214 / RYT-215: Threads, the map of who is tied to whom after the chosen episode. */
export function ThreadsPlace({
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  chronicle: Chronicle
  episode: number
  latest: number
  onEpisode: (episode: number) => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const query = useThreadMap()
  const full = useChronicles().data
  if (query.isPending) return <Loader aria-label={t('common.loading')} />
  if (!query.data)
    return (
      <Alert color="red" role="alert">
        <Stack gap="xs" align="flex-start">
          <Text size="sm">{t('threads.error')}</Text>
          <Button size="sm" variant="default" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </Stack>
      </Alert>
    )
  if (chronicle.people.length === 0)
    return (
      <Paper p="xl" className="chr-panel">
        <Stack gap="sm" align="flex-start">
          <Text>{t('threads.empty')}</Text>
          <Button component={Link} to={`/campaign/${campaign.id}/chronicles/cast`} variant="light">
            {t('threads.emptyAction')}
          </Button>
        </Stack>
      </Paper>
    )
  // The DM previewing as a Player sees exactly what a Player would.
  const map = campaign.role === 'dm' ? query.data : playerMap(query.data, full ?? chronicle)
  return (
    <ReactFlowProvider>
      <ThreadsBoard
        map={map}
        chronicle={chronicle}
        episode={episode}
        latest={latest}
        onEpisode={onEpisode}
      />
    </ReactFlowProvider>
  )
}

type Rect = { x: number; y: number; width: number; height: number }

/** Where the phone's editing sheet starts, as a share of the screen's height. */
const sheetTop = 1 - peekShare

/** How far the map zooms out and in. */
const zoomLimits = { min: 0.15, max: 2.2 }

/** The zoom a plot card's words read at, and the least one framing the card alone. */
const readableZoom = 0.7
const cardZoom = 0.9

/** A plot card and a note on the map, in map units (threads.css, .thr-plot and .thr-sticky). */
const plotCard = { width: 236, height: 120 }
const stickyCard = { width: 168, height: 120 }

/** How many frames the keyboard waits for the map to lay itself out again: about half a second. */
const focusFrames = 30

/** A node's centre on the map. */
const nodeCentre = (node: MapNode): Point => ({
  x: node.position.x + (node.measured?.width ?? node.width ?? 0) / 2,
  y: node.position.y + (node.measured?.height ?? node.height ?? 0) / 2,
})

type Radial = { at: Point; flow: Point; personId: string | null }
type Draft = { what: 'sticky' | 'plot'; at: Point; personId: string | null }
type Edges = ThreadEdge | LinkEdge | BundleEdge

function ThreadsBoard({
  map,
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  map: ThreadMap
  chronicle: Chronicle
  episode: number
  latest: number
  onEpisode: (episode: number) => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const phone = usePhone()
  const wide = useWide()
  const scheme = useComputedColorScheme('dark')
  const [folded, setFolded] = useState<Set<string>>(() => readFolded(campaign.id))
  const toggleFold = useCallback(
    (id: string) =>
      setFolded((current) => {
        const next = new Set(current)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        writeFolded(campaign.id, next)
        return next
      }),
    [campaign.id],
  )
  const flow = useReactFlow<MapNode, Edges>()
  const { userId } = useChronicleAccess()
  const writes = useThreadWrites()
  const actions = useMapActions(writes)
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
  const applyBatch = useChronicleBatch()
  const sheet = useSheetHolds()
  const [params, setParams] = useSearchParams()
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map')
  /** The part of the list that a card of the map asked for. */
  const [listOpen, setListOpen] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [layers, setLayers] = useState<Layers>(allLayers)
  const [connectFrom, setConnectFrom] = useState<Person | 'any' | null>(null)
  const [naming, setNaming] = useState<PersonKind | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [radial, setRadial] = useState<Radial | null>(null)
  const [legendOpen, setLegendOpen] = useState(false)
  // H3 A: the kinds the legend has hidden.
  const [hiddenKinds, setHiddenKinds] = useState<Set<string>>(new Set())
  const [far, setFar] = useState(false)
  // People the DM took off the map: they stay in the row, not at a computed spot.
  const [off, setOff] = useState<Set<string>>(new Set())
  // H2 A: the list of plots, a column on the tablet and a sheet on the phone.
  const [plotsOpen, setPlotsOpen] = useState(false)
  const [offMapOpen, setOffMapOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  // What was being added when the plots button was pressed over it on a narrow map.
  const [plotsWait, setPlotsWait] = useState<Draft | null>(null)
  // M11: the one node of the map in the tab order; arrows move it to the next one.
  const [roving, setRoving] = useState<string | null>(null)
  const [findAt, setFindAt] = useState(-1)
  const frame = useRef<HTMLDivElement>(null)
  const hold = useRef<HTMLSpanElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const cancelPick = useRef<HTMLButtonElement>(null)

  // What the URL keeps: the open panel (Back closes it) and, on the phone, who the map is about.
  const target = useMemo<PanelTarget | null>(() => {
    const [kind, id] = (params.get('open') ?? '').split(':')
    return kind && id && panelKinds.includes(kind as PanelKind)
      ? { kind: kind as PanelKind, id }
      : null
  }, [params])
  // Several keys change in one step: two calls in a row would each start from the same old URL.
  const patchParams = useCallback(
    (patch: Record<string, string | null>, replace = true) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [key, value] of Object.entries(patch))
            if (value) next.set(key, value)
            else next.delete(key)
          return next
        },
        { replace },
      )
    },
    [setParams],
  )
  const setParam = useCallback(
    (key: string, value: string | null) => patchParams({ [key]: value }),
    [patchParams],
  )
  const open = useCallback(
    (next: PanelTarget | null) => {
      setDraft(null)
      // Another card in the open sheet keeps the sheet's place in the history (Back closes it).
      if (next) keepingOverlays(() => setParam('open', `${next.kind}:${next.id}`))
      else setParam('open', null)
    },
    [setParam],
  )
  // B2, B3: "Their threads" sets the focus and closes the panel in one change of the URL. Going from
  // person to person, Back returns to the one before; with a panel or sheet open it closes that, so
  // the step takes its place in the history.
  const entered = useRef(false)
  const focusOn = useCallback(
    (id: string | null) => {
      entered.current = id !== null
      patchParams({ focus: id, open: null }, id === null || target !== null)
    },
    [patchParams, target],
  )

  const people = useMemo(() => new Map(chronicle.people.map((p) => [p.id, p])), [chronicle.people])
  const kinds = useMemo(() => new Map(map.kinds.map((k) => [k.id, k])), [map.kinds])
  const positions = useMemo(
    () => new Map(map.positions.map((p) => [p.person_id, p])),
    [map.positions],
  )
  // People of the story at this episode: not archived and already met.
  const present = useMemo(
    () =>
      chronicle.people.filter(
        (p) => !p.archived && (p.first_episode === null || p.first_episode <= episode),
      ),
    [chronicle.people, episode],
  )
  const presentIds = useMemo(() => new Set(present.map((p) => p.id)), [present])
  const drawn = useMemo(
    () =>
      map.threads.filter(
        (thread) =>
          threadMoment(thread, episode) !== 'later' &&
          !hiddenKinds.has(thread.kind_id) &&
          presentIds.has(thread.from_person) &&
          presentIds.has(thread.to_person),
      ),
    [episode, hiddenKinds, map.threads, presentIds],
  )

  // RYT-215: the URL can name who the map is about; without one it shows everyone (R6 A).
  const focusParam = params.get('focus')
  const focus = focusParam === 'all' ? null : focusParam || null
  // RYT-274, H1 A: one person with everyone around them, on a page of its own beside the map.
  const focused = focus ? people.get(focus) : undefined
  // RYT-240: what each member receives through their factions, for the cards and the list.
  const inherited = useMemo(
    () => inheritedThreads(map.threads, chronicle.memberships, chronicle.people),
    [chronicle.memberships, chronicle.people, map.threads],
  )
  // What a person receives now, among the threads the map draws.
  const receivedBy = useCallback(
    (id: string) =>
      inherited.filter(
        (piece) =>
          piece.person_id === id &&
          piece.from_episode <= episode &&
          (piece.until_episode === null || episode < piece.until_episode) &&
          drawn.some((thread) => thread.id === piece.thread.id),
      ),
    [drawn, episode, inherited],
  )
  // RYT-274, F1 A: the one faction whose frame each person stands in.
  const homes = useMemo(
    () => homesAt(present, chronicle.memberships, episode),
    [chronicle.memberships, episode, present],
  )
  // H3: someone with threads but no spot is drawn at a computed one, by their faction or beside a
  // partner; nothing is written because the map was looked at (the DM's view saves them, once).
  const spots = useMemo(() => {
    const result = new Map<string, Point>()
    for (const p of map.positions) result.set(p.person_id, { x: p.x, y: p.y })
    const linked = new Set<string>()
    for (const thread of map.threads) {
      linked.add(thread.from_person)
      linked.add(thread.to_person)
    }
    // A faction with members stands where they stand: its banner needs no spot of its own.
    const grouped = new Set(chronicle.memberships.map((m) => m.faction_id))
    const waiting = present.filter(
      (p) => linked.has(p.id) && !result.has(p.id) && !off.has(p.id) && !grouped.has(p.id),
    )
    const taken = [...result.values()]
    for (const person of waiting) {
      const home = homes.get(person.id)?.faction
      const mate =
        home &&
        present.find(
          (p) => p.id !== person.id && result.has(p.id) && homes.get(p.id)?.faction === home,
        )
      const partner = map.threads
        .filter((x) => x.from_person === person.id || x.to_person === person.id)
        .map((x) => result.get(x.from_person === person.id ? x.to_person : x.from_person))
        .find(Boolean)
      const near = mate ? result.get(mate.id) : partner
      const spot = freeSpotNear(near ?? taken[0] ?? { x: 0, y: 0 }, taken)
      taken.push(spot)
      result.set(person.id, spot)
    }
    return result
  }, [chronicle.memberships, homes, map.positions, map.threads, off, present])
  // RYT-240, P7 A: bundles of identical threads one faction thread can stand for. For the DM,
  // Players must read the same story after the change too.
  const convertWith = useCallback(
    (only: Set<string> | null) =>
      findConversion(map.threads, chronicle.memberships, chronicle.people, {
        stickies: map.stickies,
        secret: chronicle.dm
          ? {
              people: new Set(chronicle.people.filter((p) => p.dm_only).map((p) => p.id)),
              kinds: new Set(map.kinds.filter((k) => k.dm_only).map((k) => k.id)),
            }
          : null,
        only,
      }),
    [chronicle.dm, chronicle.memberships, chronicle.people, map.kinds, map.stickies, map.threads],
  )
  const conversion = useMemo(() => convertWith(null), [convertWith])
  const groupsToOffer = useMemo(
    () => (chronicle.dm ? groupEntries(chronicle.people) : []),
    [chronicle.dm, chronicle.people],
  )
  const [converting, setConverting] = useState(false)
  // Over the whole story, so a faction keeps its colour from one episode to the next.
  const colours = useMemo(
    () =>
      factionColours(
        chronicle.people.filter((p) => p.kind === 'faction' && !p.archived),
        map.zones,
      ),
    [chronicle.people, map.zones],
  )
  // RYT-239: each faction's frame, banner and members at this episode.
  const frames = useMemo(
    () =>
      factionFrames({
        people: present,
        memberships: chronicle.memberships,
        homes,
        colours,
        spots,
        episode,
        nodeWidth: personWidth,
        markOf: (id) => monogramSize(people.get(id)?.size ?? 2),
      }),
    [chronicle.memberships, colours, episode, homes, people, present, spots],
  )
  // The frames, and from afar a card for whoever is in none (F2 A).
  const areas = useMemo(() => {
    const own = frames.flatMap((frame) => frame.area ?? [])
    const loose = present.filter((p) => p.kind !== 'faction' && !homes.has(p.id))
    const card = looseArea(
      loose.flatMap((p) => spots.get(p.id) ?? []),
      own,
      t('threads.list.noFaction'),
    )
    return card ? [...own, card] : own
  }, [frames, homes, present, spots, t])
  // Who stands in a frame without being in the faction at this episode, with why.
  const away = useMemo(
    () =>
      new Map<string, MemberState>(
        [...homes].flatMap(([id, home]) => (home.at.state === 'in' ? [] : [[id, home.at]])),
      ),
    [homes],
  )
  // A folded faction stands for its members in it at this episode.
  const foldedMembers = useMemo(() => {
    const result = new Map<string, Set<string>>()
    for (const frame of frames) {
      if (!folded.has(frame.faction.id) || !frame.banner) continue
      const inside = frame.members.filter((m) => m.at.state === 'in').map((m) => m.personId)
      if (inside.length > 0) result.set(frame.faction.id, new Set(inside))
    }
    return result
  }, [folded, frames])
  const framed = new Set(frames.filter((f) => f.banner).map((f) => f.faction.id))
  // A faction with members stands where they stand, and one nobody has joined yet waits for them.
  const joined = new Set(chronicle.memberships.map((m) => m.faction_id))
  const unplaced = present.filter((p) => !spots.has(p.id) && !framed.has(p.id) && !joined.has(p.id))
  const mode = focused ? 'around' : viewMode
  // The list and one person's threads take the map's place: what it showed is kept for its return.
  const drawnView = useRef<{ view: Viewport | null; ready: boolean }>({ view: null, ready: false })
  const lastMode = useRef(mode)
  useEffect(() => {
    if (mode !== 'map') drawnView.current.ready = false
    const left = lastMode.current === 'around' && mode !== 'around'
    lastMode.current = mode
    // Leaving a person by their own button or by Back takes what held the keyboard away. The map may
    // be drawn for the first time then: it opens, fits and may step back to the zones' cards.
    if (left && focusLost())
      focusWhenReady(
        () =>
          board.current?.querySelector<HTMLElement>(
            '.thr-ring-card, .react-flow__node[tabindex="0"], .thr-list-fold',
          ),
        { preventScroll: true, settle: 900 },
      )
  }, [mode])
  // H3 A: what this episode brings, and the part of it the reader asked to see alone.
  const news = useMemo(
    () => newsAt(episode, chronicle.episodes[0]?.number ?? 1, drawn, present, map.plots),
    [chronicle.episodes, drawn, episode, map.plots, present],
  )
  const [asked, setAsked] = useState<{ episode: number; what: keyof News } | null>(null)
  // The loose ends of the episode stay asked for while their column or sheet is open.
  const only =
    asked?.episode === episode &&
    news[asked.what].size > 0 &&
    (asked.what !== 'plots' || mode !== 'map' || plotsOpen)
      ? asked.what
      : null
  const newPeople = useMemo(() => {
    if (!only) return null
    if (only === 'people') return news.people
    if (only === 'plots')
      return new Set(map.plots.filter((p) => news.plots.has(p.id)).flatMap((p) => p.people))
    return new Set(
      drawn.filter((x) => news.threads.has(x.id)).flatMap((x) => [x.from_person, x.to_person]),
    )
  }, [drawn, map.plots, news, only])
  const party = useMemo(
    () => partyPeople(present, chronicle.memberships, episode),
    [chronicle.memberships, episode, present],
  )
  // H7 A: a tap away from the map's opening view, the Player's own character; else the party.
  const ownCharacter = useOwnCharacter()
  const shortcut =
    castOfCharacter(present, ownCharacter) ?? partyFaction(present, chronicle.memberships, episode)
  const matches = useMemo(() => {
    if (!search.trim()) return null
    return new Set(present.filter((p) => personMatches(p, search)).map((p) => p.id))
  }, [present, search])
  // The frame, or from afar the card, that stands for someone; a faction's own stands for it.
  const areaOf = useCallback(
    (id: string) => {
      const known = (area: string | undefined) =>
        areas.some((a) => a.id === area) ? (area ?? null) : null
      const frame = frames.find((f) => f.faction.id === id)
      const home = homes.get(frame && !frame.area ? (frame.members[0]?.personId ?? '') : id)
      if (frame?.area) return frame.area.id
      if (home) return known(frames.find((f) => f.faction.id === home.faction)?.area?.id)
      return spots.has(id) ? known(looseAreaId) : null
    },
    [areas, frames, homes, spots],
  )
  const plots = useMemo(() => plotsAt(map.plots, episode), [episode, map.plots])
  const openPlots = plots.filter(
    (plot) => plot.closed_episode === null || plot.closed_episode > episode,
  )
  // Far away: what each zone holds, or while a part of the news is asked for, how much of it.
  const zoneCounts = useMemo(() => {
    const counts = new Map<string, ZoneCount>()
    const at = (id: string) => {
      const count = counts.get(id) ?? { people: only ? null : 0, plots: 0, threads: 0 }
      counts.set(id, count)
      return count
    }
    for (const area of areas) at(area.id)
    if (!only || only === 'people')
      for (const person of present) {
        // Whoever left stands in the frame and is no longer one of them, as its banner counts.
        if (person.kind === 'faction' || away.has(person.id)) continue
        const zone = only && !news.people.has(person.id) ? null : areaOf(person.id)
        if (zone) at(zone).people = (at(zone).people ?? 0) + 1
      }
    if (!only || only === 'plots')
      for (const plot of openPlots) {
        const zone = only && !news.plots.has(plot.id) ? null : plotArea(plot, areaOf)
        if (zone) at(zone).plots++
      }
    if (only === 'threads')
      for (const thread of drawn)
        if (news.threads.has(thread.id))
          for (const zone of new Set([thread.from_person, thread.to_person].map(areaOf)))
            if (zone) at(zone).threads = (at(zone).threads ?? 0) + 1
    return counts
  }, [areaOf, areas, away, drawn, news, only, openPlots, present])
  // Far away the search shows which zones hold whom it finds; the news, which hold any of it.
  const foundZones = useMemo(() => {
    if (matches) return new Set([...matches].map(areaOf).filter((id): id is string => id !== null))
    if (!only) return null
    const some = [...zoneCounts].filter(([, count]) => count.people || count.plots || count.threads)
    return new Set(some.map(([id]) => id))
  }, [areaOf, matches, only, zoneCounts])
  // And between them, the lines of the threads in sight.
  const crossing = useMemo(
    () =>
      zoneBundles(
        !only ? drawn : only === 'threads' ? drawn.filter((x) => news.threads.has(x.id)) : [],
        areaOf,
      ),
    [areaOf, drawn, news, only],
  )

  // H1 D: what a selection is about. The open person, thread or plot, the people the search finds
  // with their threads, or what the episode brought (H3 A); the rest of the map fades.
  const openPlot =
    target?.kind === 'plot' ? (map.plots.find((plot) => plot.id === target.id) ?? null) : null
  const highlight = useMemo(() => {
    const ids = new Set<string>()
    const threads = new Set<string>()
    const around = (id: string) => {
      ids.add(id)
      for (const thread of drawn)
        if (thread.from_person === id || thread.to_person === id) {
          threads.add(thread.id)
          ids.add(thread.from_person)
          ids.add(thread.to_person)
        }
      // What reaches them through a faction lights up as far as its banner.
      for (const piece of receivedBy(id)) {
        threads.add(piece.thread.id)
        ids.add(piece.faction_id)
        ids.add(piece.other_id)
      }
    }
    if (target?.kind === 'person') {
      around(target.id)
      // A folded faction stands for its members: their threads with the outside light up too.
      for (const member of foldedMembers.get(target.id) ?? []) around(member)
    } else if (target?.kind === 'thread') {
      const thread = map.threads.find((x) => x.id === target.id)
      if (thread) {
        threads.add(thread.id)
        ids.add(thread.from_person)
        ids.add(thread.to_person)
      }
    } else if (openPlot) for (const id of openPlot.people) ids.add(id)
    else if (target?.kind === 'sticky') {
      const sticky = map.stickies.find((x) => x.id === target.id)
      if (sticky?.person_id) around(sticky.person_id)
    }
    if (ids.size === 0 && matches) for (const id of matches) around(id)
    else if (ids.size === 0 && only) {
      for (const id of newPeople ?? []) ids.add(id)
      if (only === 'threads') for (const id of news.threads) threads.add(id)
    }
    return ids.size > 0 || (matches !== null && matches.size === 0)
      ? { people: ids, threads }
      : null
  }, [
    drawn,
    foldedMembers,
    map.stickies,
    map.threads,
    matches,
    newPeople,
    news,
    only,
    openPlot,
    receivedBy,
    target,
  ])
  const ringed = useMemo(() => new Set(openPlot?.people ?? []), [openPlot])
  const farView = far && layers.zones && areas.length > 0
  // E1 C, E2 A: far away on the phone, the zones as cards on a ring that fits the screen.
  const ringView = phone && farView

  // H12: what others change glows for a moment, with their name.
  const [lastMap, setLastMap] = useState(map)
  const [fresh, setFresh] = useState<Map<string, string>>(new Map())
  if (map !== lastMap) {
    setLastMap(map)
    const changed = changedByOthers(lastMap, map, userId)
    if (changed.size > 0) setFresh((current) => new Map([...current, ...changed]))
  }
  useEffect(() => {
    if (fresh.size === 0) return
    const timer = window.setTimeout(() => setFresh(new Map()), 4000)
    return () => window.clearTimeout(timer)
  }, [fresh])

  // Only the DM's view saves those spots, once and together. A plain move: nothing was moved, so
  // no arrangement is recorded and none is pushed out of the history.
  const tried = useRef(new Set<string>())
  const saveSpots = writes.move.mutateAsync
  useEffect(() => {
    if (!map.dm) return
    const waiting = [...spots.keys()].filter((id) => !positions.has(id) && !tried.current.has(id))
    if (waiting.length === 0) return
    for (const id of waiting) tried.current.add(id)
    void saveSpots(
      waiting.map((id) => ({
        person_id: id,
        x: tenth(spots.get(id)!.x),
        y: tenth(spots.get(id)!.y),
        revision: null,
      })),
    ).catch(() => undefined)
  }, [map.dm, positions, saveSpots, spots])

  // Everyone on the map, whatever the episode, as Rearrange places them: the row and the archive
  // stay out.
  const orbit = useMemo(() => {
    const list: OrbitPerson[] = []
    const marks: { id: string; at: Point }[] = []
    // Whoever has not come yet, and whoever is hidden from this episode, keeps to their faction.
    const everyone = homesAt(chronicle.people, chronicle.memberships, episode, true)
    const settled = new Set([...everyone.values()].map((home) => home.faction))
    for (const person of chronicle.people) {
      const at = spots.get(person.id)
      if (!at || person.archived || (person.dm_only && !map.dm)) continue
      // A faction goes where its people go; one without anybody has a place of its own.
      if (person.kind === 'faction' && settled.has(person.id)) continue
      const mark = monogramSize(person.size)
      const home = everyone.get(person.id)?.faction
      marks.push({ id: person.id, at: { x: at.x + personWidth / 2, y: at.y + mark / 2 } })
      list.push({
        id: person.id,
        zone: home ? areaId(home) : null,
        party: !!person.played_by.trim(),
        mark,
      })
    }
    // A faction's threads pull its frame: they count as one of its people's.
    const stand = new Map<string, string>()
    for (const [id, home] of everyone)
      if (!stand.has(home.faction) && list.some((p) => p.id === id)) stand.set(home.faction, id)
    const threads = map.threads.map((x) => ({
      from: stand.get(x.from_person) ?? x.from_person,
      to: stand.get(x.to_person) ?? x.to_person,
    }))
    return { people: list, marks, threads }
  }, [chronicle.memberships, chronicle.people, episode, map.dm, map.threads, spots])
  // The faction in the middle: the one holding most people a player plays (R6 A).
  const partyZone = useMemo(() => {
    const id = partyZoneId(orbit.people, orbit.threads)
    return areas.find((area) => area.id === id) ?? null
  }, [areas, orbit])
  // F5 A: frames laid over each other by a map placed by hand; Rearrange sorts them out.
  const crossed = useMemo(
    () =>
      framesCross(
        areas,
        orbit.marks.filter((mark) => presentIds.has(mark.id)),
        homes,
      ),
    [areas, homes, orbit, presentIds],
  )

  // The map's nodes and edges at this episode, through the layers that are on.
  // A member's name says when they left or join the faction they stand in.
  const awayLabel = useCallback(
    (name: string, at: MemberState | undefined) =>
      at?.state === 'left'
        ? `${name}, ${t('threads.faction.left', { episode: at.until })}`
        : at?.state === 'later'
          ? `${name}, ${t('threads.faction.later', { episode: at.from })}`
          : name,
    [t],
  )
  const built = useMemo(() => {
    const nodes: MapNode[] = []
    const edges: Edges[] = []
    if (layers.zones)
      for (const area of areas) {
        // Up close a folded faction needs no frame, and nobody's card is only for afar.
        if (!farView && (area.empty || (area.faction && foldedMembers.has(area.faction)))) continue
        nodes.push({
          id: area.id,
          type: 'zone',
          position: { x: area.x, y: area.y },
          data: { zone: area },
          width: area.width,
          height: area.height,
          zIndex: farView ? 1 : -1,
          draggable: false,
          // Selected, React Flow would lift its lines over the other cards.
          selectable: false,
          // Up close its banner says it.
          ariaLabel: farView ? area.name : undefined,
          className: farView ? 'thr-zone-node is-far' : 'thr-zone-node',
        })
      }
    const hiddenByFold = new Set([...foldedMembers.values()].flatMap((ids) => [...ids]))
    for (const person of present) {
      const at = spots.get(person.id)
      if (!at || person.kind === 'faction') continue
      nodes.push({
        id: person.id,
        type: 'person',
        position: { x: at.x, y: at.y },
        data: { person, away: away.get(person.id) },
        width: personWidth,
        ariaLabel: awayLabel(person.name, away.get(person.id)),
        // Far away a card stands for them.
        hidden: (farView && areaOf(person.id) !== null) || hiddenByFold.has(person.id),
      })
    }
    // RYT-239: a faction's banner on its frame's top edge, or the faction folded in its middle.
    for (const frame of frames) {
      const { faction, banner } = frame
      if (!banner) continue
      const members = foldedMembers.get(faction.id)
      const box = frame.area
      const at =
        members && box
          ? { x: box.x + box.width / 2 - factionWidth / 2, y: box.y + box.height / 2 - 70 }
          : { x: banner.x - factionWidth / 2, y: banner.y - bannerDrop }
      nodes.push({
        id: faction.id,
        type: 'faction',
        position: at,
        data: {
          faction,
          colour: frame.colour,
          count: frame.members.filter((m) => m.at.state === 'in').length,
          folded: Boolean(members),
          faces: [...(members ?? [])].map((id) => people.get(id)).filter((p) => p !== undefined),
        },
        width: factionWidth,
        // Above its frame and its people. Carried by its banner, it takes its people along.
        zIndex: 1005,
        ariaLabel: [
          faction.name,
          t('threads.faction.members', {
            count: frame.members.filter((m) => m.at.state === 'in').length,
          }),
          ...(members ? [t('threads.faction.folded')] : []),
        ].join(', '),
        hidden: farView && areaOf(faction.id) !== null,
      })
    }
    const placedIds = new Set(
      nodes.filter((n) => n.type === 'person' || n.type === 'faction').map((n) => n.id),
    )
    const shownThreads = new Set(drawn.map((x) => x.id))
    if (layers.notes)
      for (const sticky of map.stickies) {
        if (sticky.person_id && !placedIds.has(sticky.person_id)) continue
        if (sticky.thread_id && !shownThreads.has(sticky.thread_id)) continue
        nodes.push({
          id: sticky.id,
          type: 'sticky',
          position: { x: sticky.x, y: sticky.y },
          data: { sticky },
          ariaLabel: t('threads.note.title'),
          hidden: farView,
        })
        if (sticky.person_id)
          edges.push({
            id: `link-${sticky.id}`,
            type: 'link',
            source: sticky.id,
            target: sticky.person_id,
            sourceHandle: 'a',
            targetHandle: 't',
            focusable: false,
            selectable: false,
            hidden: farView,
          })
      }
    // H2 A: plots live in their list; the open one is drawn beside its people, linked to them.
    if (openPlot && !farView) {
      nodes.push({
        id: openPlot.id,
        type: 'plot',
        position: { x: openPlot.x, y: openPlot.y },
        data: { plot: openPlot },
        ariaLabel: `${t('threads.plot.title')}: ${openPlot.body}`,
      })
      for (const id of openPlot.people.filter((id) => placedIds.has(id)))
        edges.push({
          id: `link-${openPlot.id}-${id}`,
          type: 'link',
          source: openPlot.id,
          target: id,
          sourceHandle: 'a',
          targetHandle: 't',
          focusable: false,
          selectable: false,
          className: 'thr-plot-link is-open',
        })
    }
    // R3 A: with the zones on, a thread without a motive between two people of the same zone
    // (the party's companions) stays out of the way until one of them is open.
    const opened =
      target?.kind === 'person' ? target.id : target?.kind === 'thread' ? target.id : null
    const quiet = (thread: Thread) => {
      if (!layers.zones || thread.motive.trim()) return false
      if (opened && [thread.id, thread.from_person, thread.to_person].includes(opened)) return false
      if (highlight?.threads.has(thread.id)) return false
      const zone = areaOf(thread.from_person)
      return zone !== null && zone === areaOf(thread.to_person)
    }
    let threadsDrawn = drawn.filter((thread) => !quiet(thread))
    // A folded faction takes its members' threads with the outside, merged per other end and kind.
    const merged = new Map<string, { count: number; first: Thread; other: string }>()
    for (const [factionId, members] of foldedMembers) {
      const result = foldThreads(threadsDrawn, factionId, members)
      threadsDrawn = result.kept
      for (const entry of result.merged) {
        const first = entry.threads[0]!
        const fromIn = members.has(first.from_person)
        threadsDrawn.push({
          ...first,
          id: `merged-${entry.key}`,
          from_person: fromIn ? factionId : first.from_person,
          to_person: fromIn ? first.to_person : factionId,
        })
        merged.set(`merged-${entry.key}`, {
          count: entry.threads.length,
          first,
          other: entry.other,
        })
      }
    }
    // Several threads between the same two people bow apart, each in its lane.
    const lanes = new Map<string, string[]>()
    for (const thread of threadsDrawn) {
      if (!placedIds.has(thread.from_person) || !placedIds.has(thread.to_person)) continue
      const key = [thread.from_person, thread.to_person].sort().join('|')
      lanes.set(key, [...(lanes.get(key) ?? []), thread.id])
    }
    for (const thread of threadsDrawn) {
      const key = [thread.from_person, thread.to_person].sort().join('|')
      const lane = lanes.get(key)
      if (!lane) continue
      // A lane's bow follows the pair's order, so a reversed thread still takes its own side.
      const flip = thread.from_person > thread.to_person ? -1 : 1
      const index = lane.indexOf(thread.id)
      edges.push({
        id: thread.id,
        type: 'thread',
        source: thread.from_person,
        target: thread.to_person,
        sourceHandle: 'a',
        targetHandle: 't',
        data: {
          // A merged line draws as the first of its threads. Standing for several, it opens its
          // other end, whose card lists each one; standing for one, it opens that thread.
          thread: merged.get(thread.id)?.first ?? thread,
          lane: flip === 1 ? index : lane.length - 1 - index,
          lanes: lane.length,
          merged: merged.get(thread.id)?.count,
          other: (merged.get(thread.id)?.count ?? 0) > 1 ? merged.get(thread.id)?.other : undefined,
        },
        focusable: false,
        hidden: farView,
      })
    }
    // H1 D: far away, one line between two zones for all the threads that cross between them.
    if (farView)
      for (const pair of crossing)
        edges.push({
          id: `bundle-${pair.from}-${pair.to}`,
          type: 'bundle',
          source: pair.from,
          target: pair.to,
          sourceHandle: 'a',
          targetHandle: 't',
          data: {
            count: pair.count,
            around:
              partyZone && pair.from !== partyZone.id && pair.to !== partyZone.id
                ? partyZone.id
                : undefined,
          },
          focusable: false,
          selectable: false,
          zIndex: 0,
        })
    return { nodes, edges }
  }, [
    areaOf,
    areas,
    away,
    awayLabel,
    crossing,
    farView,
    foldedMembers,
    frames,
    highlight,
    layers,
    map.stickies,
    openPlot,
    people,
    present,
    spots,
    t,
    target,
    partyZone,
    drawn,
  ])

  // A node being dragged never jumps to a position that arrives meanwhile (H12).
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(built.nodes)
  // M11: one tab stop for the whole map. The nodes the arrows walk between are the people and
  // notes up close, the zones far away; only the current one is in the tab order.
  const walkable = useCallback(
    (node: MapNode) =>
      // The phone's ring of zones stands for the map: its cards are the ones to tab through.
      !ringView &&
      !node.hidden &&
      (farView ? node.type === 'zone' || node.type === 'person' : node.type !== 'zone'),
    [farView, ringView],
  )
  const tabStop = useMemo(() => {
    const candidates = built.nodes.filter(walkable)
    if (roving && candidates.some((n) => n.id === roving)) return roving
    return (
      candidates
        .slice()
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0]?.id ?? null
    )
  }, [built.nodes, roving, walkable])
  // The nodes as the map's data says, keeping what is selected and what is being dragged.
  const sync = useCallback(
    (current: MapNode[]) => {
      const before = new Map(current.map((n) => [n.id, n]))
      return built.nodes.map((node) => {
        const focusable = walkable(node) ? node.id === tabStop : false
        const old = before.get(node.id)
        if (!old) return { ...node, focusable }
        return old.dragging
          ? { ...node, focusable, position: old.position, dragging: true, selected: old.selected }
          : { ...node, focusable, selected: old.selected, measured: old.measured }
      })
    },
    [built.nodes, tabStop, walkable],
  )
  useEffect(() => {
    setNodes(sync)
  }, [setNodes, sync])

  // H1: the map fills the screen below the page header, whatever the header holds; what floats
  // over the map on wide screens starts below the toolbar, however tall it has grown.
  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const measure = () => {
      const top = node.getBoundingClientRect().top + window.scrollY
      node.style.setProperty('--thr-top', `${Math.round(top)}px`)
      node.style.setProperty('--thr-bar', `${toolbarHeight(node)}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    // Text made larger or smaller moves the map down or up without resizing the window.
    let later = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(later)
      later = requestAnimationFrame(measure)
    })
    observer.observe(document.body)
    const toolbar = node.querySelector(':scope > .thr-toolbar')
    if (toolbar) observer.observe(toolbar)
    return () => {
      window.removeEventListener('resize', measure)
      cancelAnimationFrame(later)
      observer.disconnect()
    }
  }, [mode])

  // A zone shown up close: fitted, or, when it is too big for the screen at a readable size, the
  // middle of the people and notes it holds (the zone's middle when it holds none).
  const showZone = useCallback(
    async (zone: Area, duration: number) => {
      const legible = 0.45
      const { x, y, width, height } = zone
      // The phone's dock and banner leave the map's edges as they are.
      const clear = fitRoom(
        wide,
        board.current,
        phone ? { ...fitUsual, besideZoom: false } : undefined,
      )
      const pane = paneOf(board.current)
      if (!pane) return
      // Its banner stands on its top edge and grows up with a long name; a small faction does not fill
      // the screen.
      const over = 24 + bannerRise(zone.name)
      await flow.setViewport(
        getViewportForBounds(
          { x, y: y - over, width, height: height + over },
          pane.width,
          pane.height,
          zoomLimits.min,
          1.1,
          px(clear),
        ),
        { duration },
      )
      if (flow.getZoom() >= legible) return
      const held = flow
        .getNodes()
        .filter((n) => n.type !== 'zone' && !n.hidden && inZone(zone, nodeCentre(n)))
      const middle =
        held.length > 0
          ? (() => {
              const b = flow.getNodesBounds(held)
              return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
            })()
          : { x: x + width / 2, y: y + height / 2 }
      // Never so far in that the zone's name, at its top left, leaves the screen.
      const room = paneOf(board.current)
      const across = room?.width ?? 360
      const down = room?.height ?? 480
      await flow.setCenter(
        Math.min(middle.x, x + (across / 2 - 16) / legible),
        Math.min(middle.y, y + (down / 2 - 40) / legible),
        { zoom: legible, duration },
      )
    },
    [flow, wide, phone],
  )

  // The keyboard never falls to the page's body when what held it goes away (a ring card, a
  // toolbar button turned off, a notice): it lands on the map's tab stop, or the ring's first card.
  // While the map re-lays itself out (a few frames) no node may take the focus yet: it is tried
  // again each frame until one does. `from` is moved on as well, unless the user has already put
  // the keyboard somewhere else.
  const refocus = useCallback(
    (prefer?: string | string[], { from }: { from?: Element | null } = {}) => {
      const wanted = prefer === undefined ? [] : Array.isArray(prefer) ? prefer : [prefer]
      let tries = 0
      const attempt = () => {
        const moving = tries === 0 && !!from && document.activeElement === from
        const room = frame.current ?? board.current?.querySelector<HTMLElement>('.thr-list')
        const held = document.activeElement === hold.current
        if (!(moving || held || focusLost(noticesRoot))) return
        // Coming back to the map or the list, it may take a few frames to be there.
        if (!room) {
          if (tries++ < focusFrames) requestAnimationFrame(attempt)
          return
        }
        const candidates = [
          ...wanted.map((id) =>
            room.querySelector<HTMLElement>(
              `.react-flow__node[data-id="${CSS.escape(id)}"], .thr-ring-card[data-zone="${CSS.escape(id)}"]`,
            ),
          ),
          room.querySelector<HTMLElement>('.thr-ring-card'),
          room.querySelector<HTMLElement>('.react-flow__node[tabindex="0"]'),
          room.querySelector<HTMLElement>('.thr-list-fold'),
        ]
        for (const target of candidates) {
          if (!target) continue
          target.focus({ preventScroll: true })
          if (document.activeElement === target) return
        }
        if (tries++ < focusFrames) requestAnimationFrame(attempt)
      }
      requestAnimationFrame(() => requestAnimationFrame(attempt))
    },
    [],
  )

  const panelUp = !phone && (draft !== null || target !== null)
  // R27-S2: far away the cards keep their size on screen, so frames laid close together may bring two
  // over each other: they step apart (fit-view.ts `apart`, as Fit foresees) whenever the zoom or the
  // map changes. On the view Fit left, those still under a tool or cut are set in rows (`pack`), and
  // they stay so while the map is only moved. The shift is set on each card, in map units.
  const framedView = useRef<Viewport | null>(null)
  const settledCards = useRef<{ key: string; shifts: Point[] } | null>(null)
  // Where each card ended up, in map units: the lines between them go there.
  const [cardAt, setCardAt] = useState<ReadonlyMap<string, Point>>(new Map())
  useEffect(() => {
    const root = frame.current?.querySelector<HTMLElement>('.react-flow__viewport')
    if (!far || !root) return
    let queued = 0
    const spread = () => {
      queued = 0
      const view = flow.getViewport()
      const { zoom } = view
      const pane = paneOf(board.current)
      const cards = [...root.querySelectorAll<HTMLElement>('.thr-zone-card')].filter(
        (card) => card.offsetWidth > 0,
      )
      if (!pane || cards.length === 0) return
      cards.forEach((card) => sizes.observe(card))
      const now = (card: HTMLElement, axis: 'x' | 'y') =>
        (parseFloat(card.style.getPropertyValue(`--thr-card-d${axis}`)) || 0) * zoom
      const onPane = (box: DOMRect) => ({
        left: box.left - pane.left,
        top: box.top - pane.top,
        right: box.right - pane.left,
        bottom: box.bottom - pane.top,
      })
      const boxes = cards.map((card) => {
        const box = onPane(card.getBoundingClientRect())
        const x = now(card, 'x')
        const y = now(card, 'y')
        return {
          left: box.left - x,
          top: box.top - y,
          right: box.right - x,
          bottom: box.bottom - y,
        }
      })
      const ids = cards.map((card) => card.closest<HTMLElement>('.react-flow__node')?.dataset.id)
      const framed = framedView.current
      const atFit =
        !!framed &&
        Math.abs(framed.zoom - zoom) < 1e-4 &&
        Math.abs(framed.x - view.x) < 1 &&
        Math.abs(framed.y - view.y) < 1
      const key = [
        zoom.toFixed(4),
        ...boxes.map((b, i) => `${ids[i]}:${Math.round(b.right - b.left)}`),
      ].join()
      // Zoomed by hand, there may be room for the counts again.
      if (!atFit && framed && Math.abs(framed.zoom - zoom) >= 1e-4)
        frame.current?.removeAttribute('data-tight')
      let shifts: Point[]
      if (!atFit && settledCards.current?.key === key)
        shifts = settledCards.current.shifts.map((by) => ({ x: by.x * zoom, y: by.y * zoom }))
      else {
        shifts = apart(boxes, 8, sidewaysOf(cards.length, wide))
        if (atFit) {
          const tools = [
            ...(board.current?.querySelectorAll(
              ':scope > .thr-toolbar, .thr-zoom, .thr-dock-stack > *, .thr-plots-col, .thr-frame > .thr-panel',
            ) ?? []),
            ...document.querySelectorAll(`${noticesRoot} .mantine-Notification-root`),
          ]
            .map((tool) => onPane(tool.getBoundingClientRect()))
            .filter((box) => box.right > box.left && box.bottom > 0 && box.top < pane.height)
          const edge = 6
          const room = {
            left: edge,
            top: edge,
            right: pane.width - edge,
            bottom: pane.height - edge,
          }
          const rows = pack(boxes, shifts, tools, room)
          if (rows) shifts = rows.shifts
          // With no room for them all, the names stay and their counts go: measured again, lower.
          if (rows && rows.over > 0 && !frame.current?.hasAttribute('data-tight')) {
            frame.current?.setAttribute('data-tight', '')
            queue()
          }
        }
        settledCards.current = {
          key,
          shifts: shifts.map((by) => ({ x: by.x / zoom, y: by.y / zoom })),
        }
      }
      const places = new Map<string, Point>()
      shifts.forEach((shift, i) => {
        cards[i]!.style.setProperty('--thr-card-dx', `${shift.x / zoom}px`)
        cards[i]!.style.setProperty('--thr-card-dy', `${shift.y / zoom}px`)
        const box = boxes[i]!
        if (ids[i])
          places.set(ids[i], {
            x: Math.round(((box.left + box.right) / 2 + shift.x - view.x) / zoom),
            y: Math.round(((box.top + box.bottom) / 2 + shift.y - view.y) / zoom),
          })
      })
      setCardAt((was) => {
        const same =
          was.size === places.size &&
          [...places].every(([id, at]) => {
            const old = was.get(id)
            return !!old && Math.abs(old.x - at.x) < 3 && Math.abs(old.y - at.y) < 3
          })
        return same ? was : places
      })
    }
    const queue = () => {
      if (!queued) queued = requestAnimationFrame(spread)
    }
    // Its own shifts are written on the cards; anything else that moves (the view, a zone) asks
    // again.
    const watch = new MutationObserver((changes) => {
      if (
        changes.some(
          (change) =>
            change.type === 'childList' ||
            !(change.target as Element).classList.contains('thr-zone-card'),
        )
      )
        queue()
    })
    // R33-B2: a card drawn anew (a zone's data changed) starts without its shift: it asks too.
    watch.observe(root, {
      attributes: true,
      attributeFilter: ['style'],
      childList: true,
      subtree: true,
    })
    // R33-B2: the cards' scale follows --thr-zoom on the frame, written apart from the view's own
    // move (at once, a frame after it, with reduced motion): it asks again too.
    const scale = new MutationObserver(queue)
    if (frame.current)
      scale.observe(frame.current, { attributes: true, attributeFilter: ['style'] })
    const sizes = new ResizeObserver(queue)
    root.querySelectorAll('.thr-zone-card').forEach((card) => sizes.observe(card))
    queue()
    return () => {
      cancelAnimationFrame(queued)
      watch.disconnect()
      scale.disconnect()
      sizes.disconnect()
    }
  }, [far, flow, built, wide])
  useNoticeClearance(frame, `${mode} ${plotsOpen && !phone} ${panelUp}`)

  // A pinch handed on by the ring: the map zooms about the fingers, within its own limits.
  const zoomAbout = useCallback(
    (factor: number, at: Point) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box) return
      const { x, y, zoom } = flow.getViewport()
      const next = Math.min(zoomLimits.max, Math.max(zoomLimits.min, zoom * factor))
      const px = at.x - box.left
      const py = at.y - box.top
      void flow.setViewport({
        x: px - ((px - x) * next) / zoom,
        y: py - ((py - y) * next) / zoom,
        zoom: next,
      })
    },
    [flow],
  )

  // A zone entered from far away (its card, the ring): the keyboard goes to its first person or
  // note, top left first, or to the zone itself when it holds none.
  // The opening view waits for the faces and the measures: whoever has moved the map meanwhile
  // keeps the view they chose.
  const moved = useRef(false)
  const goToZone = useCallback(
    async (zone: Area) => {
      // Whoever is in no faction stands all over the map: they are read together in the list.
      if (!zone.faction) {
        setListOpen(zone.id)
        setViewMode('list')
        const heading = () => document.querySelector<HTMLElement>('[aria-controls="thr-part-none"]')
        focusWhenReady(() => {
          const part = heading()
          if (part && document.activeElement !== part) part.scrollIntoView({ block: 'start' })
          return part
        })
        return
      }
      // What has the keyboard now (the ring's card, the zone): moved on unless the user moves it.
      // A ring card goes away with the ring: the keyboard waits on the map meanwhile.
      if (document.activeElement?.closest('.thr-ring')) hold.current?.focus({ preventScroll: true })
      const from = document.activeElement
      moved.current = true
      // People and notes far away are hidden, not gone: they are shown once the zone is near.
      const first = flow
        .getNodes()
        .filter(
          (n) =>
            (n.type === 'person' && areaOf(n.id) === zone.id) ||
            (n.type === 'sticky' && inZone(zone, nodeCentre(n))),
        )
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0]
      if (first) setRoving(first.id)
      await showZone(zone, glide(300))
      // The ring has gone by now; the node, else the zone, else the map's tab stop.
      refocus([...(first ? [first.id] : []), zone.faction], { from })
    },
    [areaOf, flow, refocus, showZone],
  )

  // Resolves once every node drawn on the map has been measured (or after a moment, whatever).
  // Nodes off screen are not drawn, so they are never measured: they are not waited for.
  const measured = useCallback(
    () =>
      new Promise<void>((done) => {
        const start = performance.now()
        const look = () => {
          const drawn = frame.current?.querySelectorAll<HTMLElement>('.react-flow__node') ?? []
          const ready = [...drawn].every((node) => {
            const id = node.dataset.id
            return !id || !!flow.getInternalNode(id)?.measured.width
          })
          if (ready || performance.now() - start > 600) done()
          else requestAnimationFrame(look)
        }
        look()
      }),
    [flow],
  )

  // R2 A: the map opens and fits whole, its plot threads folded into seals when far. The phone
  // opens on the party's zone (R6 A).
  const frameAll = useCallback(
    async (opening: boolean) => {
      const legible = 0.45
      const duration = phone ? 0 : glide(250)
      if (phone && opening && partyZone && layers.zones) return showZone(partyZone, duration)
      // Once the map has measured what it shows, in the faces it draws with. Fitted at once, not
      // queued for the map's next measuring: a fit run inside it resizes the text it is measuring.
      await Promise.all([measured(), facesReady()])
      if (opening && moved.current) return
      const room = paneOf(board.current)
      if (!room) return
      // The people and the zones frame the view, not a far-off note; never so far out that the
      // map stops reading.
      const all = flow.getNodes()
      const framed = all.filter((n) => n.type === 'person' || n.type === 'zone')
      // H1 D: far away the zones read as cards, so a whole map with zones stays whole.
      const cards = layers.zones && areas.length > 0
      const bounds = flow.getNodesBounds(framed.length > 0 ? framed : all)
      // Many frames make a taller map: their cards, lower too, let it fit further out.
      // Without cards, the names are what reads: it opens near enough for them.
      const least = !cards
        ? opening
          ? legible
          : fitMinZoom
        : areas.length > manyCards
          ? zoomLimits.min
          : cardsMinZoom
      const nearest = (pads: ReturnType<typeof fitRoom>) =>
        Math.min(
          1.2,
          (room.width - pads.left - pads.right) / Math.max(1, bounds.width),
          (room.height - pads.top - pads.bottom) / Math.max(1, bounds.height),
        )
      if (phone) {
        const beside = fitRoom(wide, board.current, { ...fitUsual, besideZoom: false })
        const pads =
          nearest(beside) >= least
            ? beside
            : fitRoom(wide, board.current, { ...fitUsual, sides: false, besideZoom: false })
        await flow.setViewport(
          getViewportForBounds(bounds, room.width, room.height, least, 1.2, px(pads)),
          { duration },
        )
      } else {
        const { view, crowded } = bestFit({
          board: board.current,
          room,
          wide,
          bounds,
          least,
          cards,
          nodes: framed,
          floor: zoomLimits.min,
          // Far stays far up to farOut, as the map's own steadying does.
          farAt: (zoom) => zoom < (far ? farOut : farIn),
          counts: (zone) => {
            return zoneCountWords(t, zoneCounts.get(zone) ?? emptyCount)
          },
          // Beside an open column or panel first, then over them (they close); wide edges first.
          regions: [true, false].flatMap((sides, i) =>
            [48, 24, 12].map((margin, j) => ({
              pads: fitRoom(wide, board.current, { sides, besideZoom: false, margin }),
              rank: i * 3 + j,
            })),
          ),
        })
        framedView.current = view
        settledCards.current = null
        frame.current?.removeAttribute('data-tight')
        // Cards set in rows would jump at the end of a glide.
        await flow.setViewport(view, { duration: crowded ? 0 : duration })
        framedView.current = flow.getViewport()
      }
      const zoom = flow.getZoom()
      if (!phone || zoom >= legible || (cards && zoom < farIn)) return
      // A phone too far to read people but not far enough for the zone cards: the ring, then.
      if (cards) {
        const whole = flow.getNodesBounds(flow.getNodes().filter((n) => !n.hidden))
        return void flow.setCenter(whole.x + whole.width / 2, whole.y + whole.height / 2, {
          zoom: farIn - 0.02,
        })
      }
      // A phone that opens too far to read centres on the middle of the map.
      if (!opening) return
      const whole = flow.getNodesBounds(flow.getNodes())
      void flow.setCenter(whole.x + whole.width / 2, whole.y + whole.height / 2, {
        zoom: legible,
      })
    },
    [
      far,
      flow,
      layers.zones,
      areas.length,
      measured,
      partyZone,
      phone,
      showZone,
      t,
      wide,
      zoneCounts,
    ],
  )

  // RYT-272: a phone's map is little larger than its tools: once framed, it moves aside for them.
  const clearTools = useCallback(async () => {
    // The names take their size from the new zoom a frame after it.
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    )
    const room = paneOf(board.current)
    const root = frame.current
    if (!room || !root || root.hasAttribute('data-ring')) return
    const within = (parts: Element[]) => {
      const boxes = parts.map((part) => part.getBoundingClientRect())
      return {
        left: Math.min(...boxes.map((b) => b.left)) - room.left,
        top: Math.min(...boxes.map((b) => b.top)) - room.top,
        right: Math.max(...boxes.map((b) => b.right)) - room.left,
        bottom: Math.max(...boxes.map((b) => b.bottom)) - room.top,
      }
    }
    const view = flow.getViewport()
    const everyone = flow.getNodes().flatMap((node) => {
      if (node.type !== 'person' || node.hidden) return []
      const drawn = root.querySelector(`.react-flow__node[data-id="${CSS.escape(node.id)}"]`)
      const parts = drawn ? [...drawn.querySelectorAll('.thr-person-mark, .thr-person-labels')] : []
      if (parts.length > 0) return [within(parts)]
      // Off screen nobody is drawn: about where they would be.
      const left = node.position.x * view.zoom + view.x
      const top = node.position.y * view.zoom + view.y
      return [{ left, top, right: left + personWidth * view.zoom, bottom: top + 110 * view.zoom }]
    })
    const tools = [...root.querySelectorAll('.thr-zoom, .thr-dock-stack > *, .thr-banner')]
      .map((tool) => within([tool]))
      .filter((tool) => tool.right > tool.left)
    const { x, y } = clearOf(everyone, tools, room)
    if (x || y) await flow.setViewport({ x: view.x + x, y: view.y + y, zoom: view.zoom })
  }, [flow])

  const fit = useCallback(
    async (opening = false) => {
      await frameAll(opening)
      if (phone) await clearTools()
    },
    [clearTools, frameAll, phone],
  )

  // The view fits who is shown when the map first opens and once the first people are placed; back
  // from the list or from one person's threads it stays as it was left.
  const fitted = useRef<string | null>(null)
  const opening = useRef(target !== null)
  const placed = spots.size > 0
  useEffect(() => {
    if (mode !== 'map') return
    const key = String(placed)
    if (fitted.current === key || nodes.length === 0) return
    fitted.current = key
    moved.current = false
    // A link that opens something frames that instead (below).
    if (opening.current) return
    requestAnimationFrame(() => requestAnimationFrame(() => void fit(true)))
  }, [fit, mode, nodes.length, placed])

  // Words on the map keep a readable size when it is zoomed out (threads.css, --thr-lift).
  // Labels then fold to their mark where they would cover a person or an earlier label; the
  // full words stay in their accessible name, the panel and the list.
  const sorting = useRef<number | null>(null)
  const declutter = useCallback(() => {
    if (sorting.current !== null) return
    sorting.current = requestAnimationFrame(() => {
      sorting.current = null
      const root = frame.current
      if (!root) return
      const labels = [...root.querySelectorAll<HTMLElement>('.thr-label')]
      for (const label of labels) label.removeAttribute('data-crowded')
      const taken = [...root.querySelectorAll('.thr-person-mark, .thr-person-labels')].map((x) =>
        x.getBoundingClientRect(),
      )
      const overlaps = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      // A pennant that would cover someone else's name folds to its flag at the mark's corner.
      const names = [...root.querySelectorAll('.thr-person-labels')].map((x) => ({
        owner: x.closest('.thr-person'),
        box: x.getBoundingClientRect(),
      }))
      const pennants = [...root.querySelectorAll<HTMLElement>('.thr-pennant')]
      for (const pennant of pennants) pennant.removeAttribute('data-crowded')
      const spans = pennants.map((pennant) => pennant.getBoundingClientRect())
      pennants.forEach((pennant, i) => {
        const owner = pennant.closest('.thr-person')
        if (
          spans[i]!.width > 0 &&
          names.some((n) => n.owner !== owner && overlaps(n.box, spans[i]!))
        )
          pennant.setAttribute('data-crowded', '')
      })
      const boxes = labels.map((label) => label.getBoundingClientRect())
      labels.forEach((label, i) => {
        const box = boxes[i]!
        if (taken.some((x) => overlaps(x, box))) {
          label.setAttribute('data-crowded', '')
          taken.push(label.getBoundingClientRect())
        } else taken.push(box)
      })
    })
  }, [])
  useEffect(() => {
    declutter()
  }, [declutter, built, layers])
  const scaleText = useCallback(
    (zoom: number) => {
      frame.current?.style.setProperty('--thr-zoom', zoom.toFixed(3))
      frame.current?.toggleAttribute('data-near', zoom >= 0.6)
      // H1 D: far away the zones become cards; the gap between the two edges keeps it steady.
      setFar((was) => (was ? zoom < farOut : zoom < farIn))
      declutter()
    },
    [declutter],
  )

  // What a panel edits is brought into the part of the map the panel (or the phone's sheet) and
  // the plot column leave uncovered (M1, M8), unless it is already in view there.
  // An open plot thread's card is read, not only seen: when it and its people only fit too small
  // to read, the card alone is shown at a size its words read at.
  const reveal = useCallback(
    (rect: Rect, card?: Rect) => {
      const box = paneOf(board.current)
      if (!box) return
      const panelWidth = Math.min(420, box.width * 0.48) + 24
      const columnWidth = plotsOpen && !phone ? Math.min(300, box.width * 0.4) + 24 : 0
      const sheetFrom = phone ? window.innerHeight * sheetTop - box.top : box.height
      const area = {
        left: columnWidth + 16,
        top: wide ? 96 : 16,
        right: box.width - (phone ? 0 : panelWidth) - 16,
        bottom: Math.min(box.height, sheetFrom) - 16,
      }
      const across = area.right - area.left
      const down = area.bottom - area.top
      if (across < 80 || down < 80) return
      const view = flow.getViewport()
      const readable = card ? readableZoom : farOut
      const seen =
        view.zoom >= readable &&
        view.x + rect.x * view.zoom >= area.left &&
        view.x + (rect.x + rect.width) * view.zoom <= area.right &&
        view.y + rect.y * view.zoom >= area.top &&
        view.y + (rect.y + rect.height) * view.zoom <= area.bottom
      if (seen) return
      const zoomFor = (r: Rect, least: number) => {
        const fits = Math.min(across / (r.width + 120), down / (r.height + 120))
        return Math.max(farOut + 0.08, Math.min(fits, Math.max(view.zoom, least), 1.1))
      }
      let framed = rect
      let zoom = zoomFor(rect, readableZoom)
      if (card && zoom < readable) {
        framed = card
        zoom = zoomFor(card, cardZoom)
      }
      void flow.setViewport(
        {
          x: area.left + across / 2 - (framed.x + framed.width / 2) * zoom,
          y: area.top + down / 2 - (framed.y + framed.height / 2) * zoom,
          zoom,
        },
        { duration: glide(250) },
      )
    },
    [flow, phone, plotsOpen, wide],
  )
  const shown = useRef<string | null>(null)
  useEffect(() => {
    const key = target ? `${target.kind}:${target.id}` : null
    if (shown.current === key) return
    if (!target) {
      shown.current = null
      opening.current = false
      return
    }
    const spot = (id: string) => {
      const at = spots.get(id)
      const person = people.get(id)
      if (at && person)
        return { x: at.x, y: at.y, width: personWidth, height: monogramSize(person.size) + 40 }
      // RYT-239: a faction has no spot of its own; its banner, or its folded node, is where it is.
      const node = built.nodes.find((n) => n.id === id && n.type === 'faction')
      return node?.type === 'faction'
        ? {
            x: node.position.x,
            y: node.position.y,
            width: factionWidth,
            height: node.data.folded ? 150 : 64,
          }
        : null
    }
    const around = (rects: ({ x: number; y: number; width: number; height: number } | null)[]) => {
      const known = rects.filter((x) => x !== null)
      if (known.length === 0) return null
      const left = Math.min(...known.map((x) => x.x))
      const top = Math.min(...known.map((x) => x.y))
      const right = Math.max(...known.map((x) => x.x + x.width))
      const bottom = Math.max(...known.map((x) => x.y + x.height))
      return { x: left, y: top, width: right - left, height: bottom - top }
    }
    let rect: Rect | null = null
    let card: Rect | undefined
    if (target.kind === 'person') rect = spot(target.id)
    else if (target.kind === 'thread') {
      const thread = map.threads.find((x) => x.id === target.id)
      if (thread) rect = around([spot(thread.from_person), spot(thread.to_person)])
    } else if (target.kind === 'plot') {
      const plot = map.plots.find((x) => x.id === target.id)
      // m4: its card as well as its people, so the phone's sheet never covers the card.
      if (plot) {
        card = { x: plot.x, y: plot.y, ...plotCard }
        rect = around([...plot.people.map(spot), card])
      }
    } else if (target.kind === 'sticky') {
      const sticky = map.stickies.find((x) => x.id === target.id)
      if (sticky) rect = { x: sticky.x, y: sticky.y, ...stickyCard }
    }
    // Tried again once the map knows where everyone stands.
    if (!rect) return
    shown.current = key
    opening.current = false
    requestAnimationFrame(() => requestAnimationFrame(() => reveal(rect, card)))
  }, [built.nodes, map, people, reveal, spots, target])

  const viewCentre = () => {
    const box = paneOf(board.current)
    return box
      ? flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
      : { x: 0, y: 0 }
  }
  const takenSpots = () => [...spots.values()]
  const moveLabel = (id: string) => t('threads.label.move', { name: people.get(id)?.name ?? '' })

  const createThread = async (from: string, to: string, kindId?: string) => {
    const kind = kindId ?? map.kinds[0]?.id
    if (!kind || from === to) return
    const id = crypto.randomUUID()
    try {
      await actions.change(t('threads.label.thread'), 'thread', id, null, null, {
        from_person: from,
        to_person: to,
        kind_id: kind,
        motive: '',
        certainty: 'confirmed',
        from_episode: episode,
        until_episode: null,
        picture_id: null,
        dm_only: false,
      })
      setConnectFrom(null)
      open({ kind: 'thread', id })
    } catch (error) {
      failed(error)
    }
  }
  const place = async (person: Person, at: Point) => {
    try {
      await actions.move(t('threads.label.place', { name: person.name }), [
        { person_id: person.id, x: tenth(at.x), y: tenth(at.y), before: null },
      ])
    } catch (error) {
      failed(error)
    }
  }
  // M12: Add opens an empty field; the element is created with its first words.
  const startDraft = (next: Draft) => {
    setParam('open', null)
    setDraft(next)
  }
  const createAt = async (
    what: 'sticky' | 'plot',
    at: Point,
    personId: string | null,
    text: string,
  ) => {
    const id = crypto.randomUUID()
    const x = tenth(at.x)
    const y = tenth(at.y)
    try {
      if (what === 'sticky')
        await actions.change(t('threads.label.note'), 'sticky', id, null, null, {
          person_id: personId ?? null,
          thread_id: null,
          x,
          y,
          colour: 'yellow',
          body: text,
          folded: false,
          dm_only: false,
          picture_id: null,
        })
      else
        await actions.change(t('threads.label.plot'), 'plot', id, null, null, {
          body: text,
          people: personId ? [personId] : [],
          from_episode: episode,
          closed_episode: null,
          x,
          y,
          dm_only: false,
        })
      open({ kind: what, id })
    } catch (error) {
      failed(error)
    }
  }
  // O3 A: one action. Everyone the viewer has with a spot goes around the party, by faction, with the
  // loose ends; the notes on people go with them.
  // After a whole arrangement, or its undo, the view frames the new places once the map shows
  // them (or after a moment), not the old ones: the whole map, on the phone as its ring of zones.
  const settle = (shown: () => boolean, framed?: () => void) => {
    let start = 0
    const look = (now: number) => {
      start ||= now
      if (shown() || now - start > 600) {
        const was = noticeCard()
        void fit()
          .then(() => follow(was))
          .finally(framed)
      } else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  const noticeCard = () =>
    document.querySelector(`${noticesRoot} .mantine-Notification-root`)?.getBoundingClientRect()
  // R29-S1: the view framed far out hides the minimap, and the notice moves into the room it
  // leaves (use-notice-clearance.ts): framed once more, the zones stand clear of where it went.
  // It moves within a few frames of the far view starting, which the framing's glide has begun.
  const follow = (was: DOMRect | undefined) =>
    new Promise<void>((done) => {
      if (!was) return done()
      let start = 0
      const look = (time: number) => {
        start ||= time
        const now = noticeCard()
        if (!now || time - start > 300) return done()
        if (Math.abs(now.left - was.left) + Math.abs(now.top - was.top) > 2)
          return void fit().finally(done)
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
  const bounds = () => {
    const b = flow.getNodesBounds(flow.getNodes())
    return `${b.x}:${b.y}:${b.width}:${b.height}`
  }
  const arranging = writes.arrange.isPending || writes.undoArrange.isPending
  // Rearrange sends the revisions it sees: it waits for every write in flight.
  const busy = arranging || writes.writing
  const rearrange = async () => {
    if (busy) return
    const { people, marks, threads } = orbit
    if (people.length === 0) return
    // Every faction somebody belongs to, also those of a later episode, which are not drawn yet: its
    // people are placed together, and no other frame lies there when it comes.
    const held = new Set(people.flatMap((p) => p.zone ?? []))
    const boxes = [...held].map(
      (id) => areas.find((area) => area.id === id) ?? { id, x: 0, y: 0, ...emptyArea },
    )
    // The frame in the middle stays where it is, so the map does not jump.
    const middle = centreZoneId(people, boxes, threads)
    const centre = boxes.find((area) => area.id === middle)
    const layout = orbitLayout({
      people,
      zones: boxes.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
      threads,
      plots: map.plots
        .filter((p) => p.people.length > 0)
        .map((p) => ({ id: p.id, people: p.people })),
      anchor: centre
        ? { x: centre.x + centre.width / 2, y: centre.y + centre.height / 2 }
        : {
            x: marks.reduce((sum, m) => sum + m.at.x, 0) / marks.length,
            y: marks.reduce((sum, m) => sum + m.at.y, 0) / marks.length,
          },
      nodeWidth: personWidth,
    })
    const payload: ArrangePayload = {
      people: [...layout.people].map(([person_id, at]) => ({
        person_id,
        x: tenth(at.x),
        y: tenth(at.y),
        revision: positions.get(person_id)?.revision ?? null,
      })),
      plots: [...layout.plots].flatMap(([id, at]) => {
        const plot = map.plots.find((p) => p.id === id)
        return plot ? [{ id, x: tenth(at.x), y: tenth(at.y), revision: plot.revision }] : []
      }),
    }
    const drawnHere = payload.people?.find((p) => presentIds.has(p.person_id))
    const sign = drawnHere && { ...drawnHere, id: drawnHere.person_id }
    // R29-S1: the whole map comes into the window (at large text the page scrolls), so the new
    // places and the notice at the window's foot are seen together, the notice beside the tools.
    const whole = frame.current?.getBoundingClientRect()
    if (whole && whole.height <= window.innerHeight)
      // At once: Fit, a moment later, measures the notice against the map where both will stay.
      frame.current?.scrollIntoView({ block: 'nearest' })
    try {
      const done = await actions.arrange(t('threads.rearrange'), payload)
      const undo = done.undo
      // Already in order: nothing moved, so there is nothing to undo.
      if (!undo) return
      // R31-S1: the notice shows once the map is framed and it is in its place, so it does not
      // jump from under the toolbar to the map's foot as the far view begins.
      const html = document.documentElement
      html.dataset.thrNoticeWait = ''
      const shows = () => delete html.dataset.thrNoticeWait
      const cap = window.setTimeout(shows, 2500)
      rearranged.current = undoNotice(
        t('threads.rearranged'),
        async () => {
          const before = bounds()
          await undo().then(
            () =>
              settle(
                () => bounds() !== before,
                // The framing may draw the card the keyboard was put on anew: it is found again.
                () => refocus(roving ?? undefined),
              ),
            failed,
          )
        },
        true,
        () => refocus(roving ?? undefined),
      )
      // R28-S2: after the notice, so Fit sees it and keeps the new places clear of it.
      settle(
        () => {
          const node = sign && flow.getNode(sign.id)
          return (
            !!node &&
            node.position.x === sign.x &&
            node.position.y === sign.y &&
            // In its place, done sliding in.
            !!document
              .querySelector(`${noticesRoot} .mantine-Notification-root`)
              ?.parentElement?.getAnimations({ subtree: true })
              .every((one) => one.playState !== 'running')
          )
        },
        () => {
          window.clearTimeout(cap)
          shows()
          // Undone already, its own framing done first: the card the keyboard went to may be
          // drawn anew by this one.
          refocus(roving ?? undefined)
        },
      )
    } catch (error) {
      failed(error)
    }
  }
  // The Rearrange notice, while it shows: Escape on the map closes it before anything else, so
  // the keyboard can see a card it covered (the phone's ring at large text sizes).
  const rearranged = useRef<string | null>(null)
  const dismissRearranged = () => {
    const id = rearranged.current
    rearranged.current = null
    if (id === null || !noticeShown(id)) return false
    notifications.hide(id)
    return true
  }
  // `say` reports the result where the button was pressed (More tools) instead of a notice; it
  // answers false when it no longer can (More tools closed meanwhile), and the notice says it.
  const undoRedo = async (which: 'undo' | 'redo', say?: (text: string) => boolean) => {
    const whole =
      (which === 'undo' ? actions.undoLabel : actions.redoLabel) === t('threads.rearrange')
    const before = bounds()
    try {
      const label = await actions[which]()
      if (label && whole) {
        settle(() => bounds() !== before)
        // Undone or redone from elsewhere, the Rearrange notice has nothing left to offer.
        dismissRearranged()
      }
      if (label) {
        const text =
          which === 'undo' ? t('threads.undone', { label }) : t('threads.redone', { label })
        if (!say?.(text)) notificationsShow(text)
      }
    } catch (error) {
      failed(error)
    }
    // The button pressed may have turned off, or the card that had the keyboard moved away.
    if (!say) refocus(roving ?? undefined)
  }

  // O5 A: a faction carried by its banner takes its people along, with the notes on them and what
  // else lies in its frame. They move live here; it is one arrangement and one Undo.
  const carrying = useRef<{ id: string; from: Point; moves: Map<string, Point> } | null>(null)
  const onNodeDragStart = (_: unknown, node: MapNode, dragged: MapNode[]) => {
    carrying.current = null
    const factions = new Set(dragged.filter((n) => n.type === 'faction').map((n) => n.id))
    if (factions.size === 0) return
    const named = new Set(dragged.map((n) => n.id))
    const boxes = areas.filter((area) => area.faction && factions.has(area.faction))
    const goes = (id: string | null) => !!id && factions.has(homes.get(id)?.faction ?? '')
    const moves = new Map<string, Point>()
    for (const n of flow.getNodes()) {
      if (named.has(n.id)) continue
      const follows =
        n.type === 'person'
          ? goes(n.id)
          : n.type === 'zone'
            ? boxes.some((box) => box.id === n.id)
            : n.type === 'sticky' && n.data.sticky.person_id
              ? goes(n.data.sticky.person_id)
              : (n.type === 'sticky' || n.type === 'plot') &&
                boxes.some((box) => inZone(box, nodeCentre(n)))
      if (follows) moves.set(n.id, { ...n.position })
    }
    carrying.current = { id: node.id, from: { ...node.position }, moves }
  }
  const onNodeDrag = (_: unknown, node: MapNode) => {
    const c = carrying.current
    if (!c || c.id !== node.id || c.moves.size === 0) return
    const dx = node.position.x - c.from.x
    const dy = node.position.y - c.from.y
    setNodes((list) =>
      list.map((n) => {
        const start = c.moves.get(n.id)
        return start ? { ...n, position: { x: start.x + dx, y: start.y + dy }, dragging: true } : n
      }),
    )
  }
  const onNodeDragStop = (_: unknown, node: MapNode, dragged: MapNode[]) => {
    const held = carrying.current
    carrying.current = null
    if (held && held.moves.size > 0)
      setNodes((list) => list.map((n) => (held.moves.has(n.id) ? { ...n, dragging: false } : n)))
    const factions = new Set(dragged.filter((n) => n.type === 'faction').map((n) => n.id))
    const kinds = new Set(dragged.map((n) => n.type))
    // A faction, or a selection that mixes kinds, is one arrangement and one Undo.
    if (factions.size > 0 || kinds.size > 1) {
      const by = held
        ? { x: node.position.x - held.from.x, y: node.position.y - held.from.y }
        : { x: 0, y: 0 }
      const shift = (at: Point) => ({ x: tenth(at.x + by.x), y: tenth(at.y + by.y) })
      const moved = (was: Point | undefined, now: Point) =>
        !was || tenth(now.x) !== was.x || tenth(now.y) !== was.y
      const payload: ArrangePayload = { people: [], plots: [], stickies: [] }
      const send = (id: string, to: Point) => {
        const was = positions.get(id)
        if (moved(was, to))
          payload.people!.push({
            person_id: id,
            x: tenth(to.x),
            y: tenth(to.y),
            revision: was?.revision ?? null,
          })
      }
      // Its people who are not on the map at this episode go too, so the frame stays whole.
      const everyone = homesAt(chronicle.people, chronicle.memberships, episode, true)
      for (const [id, home] of everyone) {
        const at = spots.get(id)
        if (at && factions.has(home.faction) && !dragged.some((n) => n.id === id))
          send(id, shift(at))
      }
      for (const n of dragged) {
        if (n.type === 'person') send(n.id, n.position)
        else if (n.type === 'faction') {
          const at = positions.get(n.id)
          if (at) send(n.id, shift(at))
        } else if (n.type === 'plot') {
          const p = n.data.plot
          if (moved(p, n.position))
            payload.plots!.push({
              id: p.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              revision: p.revision,
            })
        } else if (n.type === 'sticky') {
          const sticky = n.data.sticky
          if (moved(sticky, n.position))
            payload.stickies!.push({
              id: sticky.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              revision: sticky.revision,
            })
        }
      }
      // Loose notes and cards lying in the frame; the notes on people follow them by themselves.
      for (const n of flow.getNodes()) {
        const start = held?.moves.get(n.id)
        if (!start || (by.x === 0 && by.y === 0)) continue
        if (n.type === 'plot')
          payload.plots!.push({ id: n.id, ...shift(start), revision: n.data.plot.revision })
        else if (n.type === 'sticky' && !n.data.sticky.person_id)
          payload.stickies!.push({ id: n.id, ...shift(start), revision: n.data.sticky.revision })
      }
      const count = Object.values(payload).reduce((sum, list) => sum + list.length, 0)
      if (count === 0) return
      const one = factions.size === 1 && dragged.length === 1 ? people.get(node.id) : undefined
      return actions
        .arrange(one ? moveLabel(one.id) : t('threads.label.moveMany'), payload)
        .catch((error) => {
          // Nothing was written: the nodes go back to where the map says they are.
          setNodes(sync)
          failed(error)
        })
    }
    const persons = dragged.filter((n) => n.type === 'person')
    if (persons.length > 0) {
      const items = persons
        .map((n) => {
          const was = positions.get(n.id)
          return {
            person_id: n.id,
            x: tenth(n.position.x),
            y: tenth(n.position.y),
            before: was ? { x: was.x, y: was.y } : null,
          }
        })
        .filter((item) => !item.before || item.before.x !== item.x || item.before.y !== item.y)
      if (items.length > 0)
        void actions
          .move(
            items.length === 1 ? moveLabel(items[0]!.person_id) : t('threads.label.moveMany'),
            items,
          )
          .catch(failed)
    }
    for (const node of dragged) saveSpot(node)
  }
  const saveSpot = (node: MapNode) => {
    const x = tenth(node.position.x)
    const y = tenth(node.position.y)
    if (node.type === 'sticky') {
      const s = node.data.sticky
      if (s.x === x && s.y === y) return
      const before = {
        person_id: s.person_id,
        thread_id: s.thread_id,
        x: s.x,
        y: s.y,
        colour: s.colour,
        body: s.body,
        folded: s.folded,
        dm_only: s.dm_only,
        picture_id: s.picture?.id ?? null,
      }
      void actions
        .change(t('threads.label.note'), 'sticky', s.id, s.revision, before, { ...before, x, y })
        .catch(failed)
    } else if (node.type === 'plot') {
      const p = node.data.plot
      if (p.x === x && p.y === y) return
      const before = {
        body: p.body,
        people: p.people,
        from_episode: p.from_episode,
        closed_episode: p.closed_episode,
        x: p.x,
        y: p.y,
        dm_only: p.dm_only,
      }
      void actions
        .change(t('threads.label.plot'), 'plot', p.id, p.revision, before, { ...before, x, y })
        .catch(failed)
    }
  }
  const onNodeClick: NodeMouseHandler<MapNode> = (_, node) => {
    setRadial(null)
    setRoving(node.id)
    // Far away a card is a place to go into.
    if (node.type === 'zone') return void (farView && goToZone(node.data.zone))
    if (picking) {
      if ((node.type === 'person' || node.type === 'faction') && node.id !== picking)
        void createThread(picking, node.id)
      setPicking(null)
      return
    }
    if (node.type === 'person' || node.type === 'sticky' || node.type === 'plot')
      open({ kind: node.type, id: node.id })
    else if (node.type === 'faction') open({ kind: 'person', id: node.id })
  }
  const onConnect = (connection: Connection) => {
    if (connection.source && connection.target && connection.source !== connection.target)
      void createThread(connection.source, connection.target)
  }
  // Cancelling a pick gives the focus back to the person it started from.
  const cancelPicking = () => {
    const from = picking
    setPicking(null)
    if (from)
      requestAnimationFrame(() =>
        frame.current
          ?.querySelector<HTMLElement>(`.react-flow__node[data-id="${from}"]`)
          ?.focus({ preventScroll: true }),
      )
  }

  // Escape anywhere on the board closes the side panel, unless it is closing a list, menu or
  // dialog of its own.
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    // A menu, popover or sheet takes its own Escape first.
    const from = event.target as HTMLElement
    if (
      from.closest(
        '[aria-haspopup][aria-expanded="true"], [role="combobox"][aria-expanded="true"], [role="dialog"], [role="menu"]',
      )
    )
      return
    // A field's Escape (clearing the search) does not also close the notice.
    if (!from.closest('input, textarea') && dismissRearranged()) {
      event.preventDefault()
      return
    }
    // R27-N1: the kinds and the plots column close from their own buttons or from inside them,
    // the keyboard back on their button.
    if (legendOpen && from.closest('.thr-legend')) {
      event.preventDefault()
      setLegendOpen(false)
      board.current?.querySelector<HTMLElement>('.thr-legend-toggle')?.focus()
      return
    }
    if (
      plotsOpen &&
      !phone &&
      from.closest('.thr-plots-col, .thr-dock-button[aria-expanded="true"]')
    ) {
      event.preventDefault()
      setPlotsOpen(false)
      board.current?.querySelector<HTMLElement>('.thr-dock-button[aria-expanded]')?.focus()
      return
    }
    if (!target || phone) return
    open(null)
  }

  // The side panel takes the focus when it opens and gives it back to what opened it on close.
  const opener = useRef<HTMLElement | null>(null)
  const fromPlots = useRef(false)
  const openKey = draft ? `draft:${draft.what}` : target ? `${target.kind}:${target.id}` : null
  useEffect(() => {
    if (phone) return
    const active = document.activeElement
    if (openKey) {
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !side.current?.contains(active)
      ) {
        opener.current = active
        fromPlots.current = !!active.closest('.thr-plots-col')
      }
      requestAnimationFrame(() => {
        if (side.current && !side.current.contains(document.activeElement))
          side.current.focus({ preventScroll: true })
      })
    } else if (opener.current) {
      const back = opener.current
      opener.current = null
      requestAnimationFrame(() => {
        if (side.current?.contains(document.activeElement)) return
        if (back.isConnected) back.focus({ preventScroll: true })
        // A plot picked from the column, which closed on the way: back to the column's button.
        else if (fromPlots.current)
          frame.current?.querySelector<HTMLElement>('.thr-dock-button[aria-expanded]')?.focus()
        else refocus()
      })
    }
  }, [openKey, phone, refocus])

  // Where the plots column and a side panel leave no map between them, what opened last stays:
  // a panel closes the column; the column, opened over a panel, closes the panel (its fields were
  // saved as they were left) and the keyboard stays on the plots button. Something being added is
  // not saved yet: over it the column waits, and the keyboard goes back to what is being written.
  // A window made that narrow closes the column.
  const togglePlots = () => {
    if (!plotsOpen && draft && (frame.current?.clientWidth ?? 0) < sideBySide) {
      setPlotsWait(draft)
      side.current?.querySelector<HTMLElement>('textarea, input')?.focus()
      return
    }
    setPlotsWait(null)
    // Opened from its own button it lists them all.
    if (asked?.what === 'plots') setAsked(null)
    setPlotsOpen((o) => !o)
  }
  // A window made wide enough lets the column open beside the draft: the request to wait goes.
  useEffect(() => {
    if (!plotsWait) return
    const widened = () => {
      if ((frame.current?.clientWidth ?? 0) >= sideBySide) setPlotsWait(null)
    }
    window.addEventListener('resize', widened)
    return () => window.removeEventListener('resize', widened)
  }, [plotsWait])
  const columnWas = useRef(plotsOpen)
  useEffect(() => {
    const opened = plotsOpen && !columnWas.current
    columnWas.current = plotsOpen
    if (!plotsOpen || !panelUp || (frame.current?.clientWidth ?? 0) >= sideBySide) return
    if (!opened) return setPlotsOpen(false)
    opener.current = null
    open(null)
  }, [open, panelUp, plotsOpen])
  useEffect(() => {
    if (!plotsOpen || !panelUp) return
    const narrowed = () => {
      if ((frame.current?.clientWidth ?? 0) < sideBySide) setPlotsOpen(false)
    }
    window.addEventListener('resize', narrowed)
    return () => window.removeEventListener('resize', narrowed)
  }, [panelUp, plotsOpen])

  // RYT-215: after a long press the finger may slide to Thread and on to a person to connect them.
  const drag = useRef<{ pointerId: number; personId: string; armed: boolean } | null>(null)
  const connect = useRef<(from: string, to: string) => void>(() => undefined)
  useEffect(() => {
    connect.current = (from, to) => void createThread(from, to)
  })
  useEffect(() => {
    const under = (event: PointerEvent) =>
      document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
    const ours = (event: PointerEvent | TouchEvent) =>
      drag.current !== null &&
      (!('pointerId' in event) || event.pointerId === drag.current.pointerId)
    // While the finger draws a thread, the map neither pans nor drags the person.
    const hold = (event: TouchEvent) => {
      if (!ours(event)) return
      event.stopPropagation()
      if (event.cancelable) event.preventDefault()
    }
    const move = (event: PointerEvent) => {
      const gesture = drag.current
      if (!gesture || !ours(event)) return
      event.stopPropagation()
      if (gesture.armed) return
      if (under(event)?.closest<HTMLElement>('[data-radial]')?.dataset.radial !== 'thread') return
      gesture.armed = true
      setRadial(null)
      setPicking(gesture.personId)
    }
    const up = (event: PointerEvent) => {
      const gesture = drag.current
      if (!gesture || !ours(event)) return
      drag.current = null
      const there = under(event)
      if (!gesture.armed) {
        // Released over another item: it runs; released anywhere else, the menu stays for a tap.
        there?.closest<HTMLButtonElement>('[data-radial]:not([data-radial="thread"])')?.click()
        return
      }
      const to = there?.closest('.react-flow__node-person')?.getAttribute('data-id')
      if (!to || to === gesture.personId) return
      event.stopPropagation()
      setPicking(null)
      connect.current(gesture.personId, to)
    }
    const stop = (event: PointerEvent) => {
      if (ours(event)) drag.current = null
    }
    window.addEventListener('touchmove', hold, { capture: true, passive: false })
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', stop, true)
    return () => {
      window.removeEventListener('touchmove', hold, { capture: true })
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', stop, true)
    }
  }, [])

  const openRadial = useCallback(
    (personId: string | null, at: Point, pointerId?: number) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box) return
      drag.current =
        personId && pointerId !== undefined ? { pointerId, personId, armed: false } : null
      setRadial({
        personId,
        at: { x: at.x - box.left, y: at.y - box.top },
        flow: flow.screenToFlowPosition(at),
      })
    },
    [flow],
  )

  // Keyboard: Enter opens the focused element, arrows move it (saved when the key is released),
  // Ctrl+Z and Ctrl+Shift+Z undo and redo, Escape leaves picking.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const field = (event.target as HTMLElement).closest('input, textarea, [contenteditable]')
    if (field) return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      const which = event.shiftKey ? 'redo' : 'undo'
      // A move with the arrows still being saved is the first to undo.
      if (saving.current)
        void saving.current.then(() => requestAnimationFrame(() => void undoRedo(which)))
      else void undoRedo(which)
      return
    }
    if (event.key === 'Escape' && (picking || radial)) {
      event.preventDefault()
      setPicking(null)
      setRadial(null)
      return
    }
    if (event.key === 'Enter') {
      // A button inside a node (a faction's fold) does its own thing.
      if ((event.target as HTMLElement).closest('button')) return
      const id = (event.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id')
      const node = id ? nodes.find((n) => n.id === id) : undefined
      if (node) onNodeClick(event as never, node)
      return
    }
    // M11: arrows walk from a node to its nearest neighbour that way; a selected node moves.
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[
      event.key
    ]
    if (!step) return
    const id = (event.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id')
    const here = id ? flow.getNode(id) : undefined
    if (!here || here.selected) return
    event.preventDefault()
    const from = nodeCentre(here)
    let best: { id: string; score: number } | null = null
    for (const node of flow.getNodes()) {
      if (node.id === here.id || !walkable(node)) continue
      const to = nodeCentre(node)
      const along = (to.x - from.x) * step[0]! + (to.y - from.y) * step[1]!
      const across = Math.abs((to.x - from.x) * step[1]!) + Math.abs((to.y - from.y) * step[0]!)
      if (along <= 0) continue
      const score = along + across * 2
      if (!best || score < best.score) best = { id: node.id, score }
    }
    if (!best) return
    const next = best.id
    setRoving(next)
    requestAnimationFrame(() =>
      frame.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${next}"]`)?.focus(),
    )
  }
  // A faction picked with Space moves with the arrows as when it is dragged: its people go along.
  // Presses that follow each other are one move, with one Undo: it is saved half a second after the
  // last one, or at once when anything else is pressed or the keyboard leaves.
  const stopDrag = useRef(onNodeDragStop)
  useEffect(() => {
    stopDrag.current = onNodeDragStop
  })
  const byKeys = useRef<{ save: () => void; timer: number } | null>(null)
  const saving = useRef<Promise<unknown> | null>(null)
  const saveKeys = () => byKeys.current?.save()
  const onArrow = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith('Arrow')) return
    const picked = flow.getNodes().filter((n) => n.selected && n.draggable !== false)
    const faction = picked.find((n) => n.type === 'faction')
    if (!faction || !(event.target as HTMLElement).closest('.react-flow__node')) return
    if (byKeys.current) window.clearTimeout(byKeys.current.timer)
    else {
      onNodeDragStart(null, faction, picked)
      const save = () => {
        window.clearTimeout(byKeys.current?.timer)
        byKeys.current = null
        const from = carrying.current?.from
        const now = flow.getNode(faction.id)?.position
        if (!from || !now) return
        const moved = picked.map((n) => ({
          ...n,
          position: { x: n.position.x + now.x - from.x, y: n.position.y + now.y - from.y },
        }))
        const lead = moved.find((n) => n.id === faction.id)!
        saving.current = Promise.resolve(stopDrag.current(null, lead, moved)).finally(() => {
          saving.current = null
        })
      }
      byKeys.current = { save, timer: 0 }
    }
    requestAnimationFrame(() => {
      const now = flow.getNode(faction.id)
      if (now && byKeys.current) onNodeDrag(null, now)
    })
  }
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith('Arrow')) return
    const pending = byKeys.current
    if (pending) {
      window.clearTimeout(pending.timer)
      pending.timer = window.setTimeout(pending.save, 500)
      return
    }
    const moved = flow.getNodes().filter((n) => n.selected)
    if (moved.length > 0) void onNodeDragStop(null, moved[0]!, moved)
  }

  const view: MapView = {
    map,
    chronicle,
    episode,
    kinds,
    people,
    layers,
    phone,
    fresh,
    matches,
    highlight,
    ringed,
    far: farView,
    partyZone: partyZone?.id ?? null,
    zoneCounts,
    foundZones,
    cardAt,
    folded,
    toggleFold,
    factionColours: new Map(frames.map((frame) => [frame.faction.id, frame.colour])),
    inherited,
    picking,
    open,
    pick: (id) => {
      setRadial(null)
      setPicking(id)
    },
    radial: (id, at, pointerId) => openRadial(id, at, pointerId),
  }

  const panelPerson = (person: Person) => (
    <PersonCard
      key={person.id}
      person={person}
      episode={episode}
      dm={chronicle.dm}
      onClose={() => open(null)}
      onOpen={(id) => open({ kind: 'person', id })}
      colour={frames.find((frame) => frame.faction.id === person.id)?.colour}
      lead={
        <PersonLead
          person={person}
          placed={positions.has(person.id)}
          onConnect={() => setConnectFrom(person)}
          onFocus={() => focusOn(person.id)}
          onTakeOff={() => {
            tried.current.add(person.id)
            setOff((list) => new Set(list).add(person.id))
            const was = positions.get(person.id)
            void actions
              .move(moveLabel(person.id), [
                {
                  person_id: person.id,
                  x: null,
                  y: null,
                  before: was ? { x: was.x, y: was.y } : null,
                },
              ])
              .catch(failed)
          }}
        />
      }
    />
  )
  const panel = draft ? (
    <NewElementEditor
      key={`${draft.what}-${draft.at.x}-${draft.at.y}`}
      what={draft.what}
      waiting={plotsWait === draft}
      onCreate={(text) => createAt(draft.what, draft.at, draft.personId, text)}
      onClose={() => setDraft(null)}
    />
  ) : target ? (
    <PanelFor
      target={target}
      actions={actions}
      onClose={() => open(null)}
      personPanel={panelPerson}
    />
  ) : null
  // H2 A: a loose end is settled from its row, at the episode being read. Its Undo takes back this
  // one, whatever was done since.
  const settled = useRef<string | null>(null)
  const resolvePlot = async (plot: Plot) => {
    const before = plotDraft(plot)
    const after = { ...before, closed_episode: episode }
    const label = t('threads.label.plot')
    try {
      const revision = await actions.change(label, 'plot', plot.id, plot.revision, before, after)
      // One notice at a time: it offers to take back the last one settled.
      if (settled.current) notifications.hide(settled.current)
      settled.current = undoNotice(
        t('threads.plot.resolved'),
        async () => {
          await actions.change(label, 'plot', plot.id, revision, after, before).catch(failed)
        },
        true,
        () => {
          // Back to its own row, which stands open again.
          const row = document.querySelector<HTMLElement>(
            `.thr-plot-resolve[data-plot="${CSS.escape(plot.id)}"]`,
          )
          if (row) row.focus()
          else refocus()
        },
      )
    } catch (error) {
      failed(error)
    }
  }
  const pickPlot = (plot: { id: string }) => {
    // Noted now: the row may be gone with the column before the panel opens.
    if (!phone && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
      fromPlots.current = true
    }
    // The list steps aside where it and the panel would leave no map between them.
    if (phone || (frame.current?.clientWidth ?? 0) < sideBySide) setPlotsOpen(false)
    open({ kind: 'plot', id: plot.id })
  }
  const plotList = (
    <PlotList
      plots={only === 'plots' ? plots.filter((plot) => news.plots.has(plot.id)) : plots}
      party={party}
      active={openPlot?.id ?? null}
      onPick={pickPlot}
      onResolve={resolvePlot}
      searchable
    />
  )
  // m2: Picture on the radial menu opens the person with their portrait choices.
  const openPortrait = (id: string) => {
    open({ kind: 'person', id })
    let tries = 0
    const look = () => {
      const button = document.querySelector<HTMLElement>(
        '.thr-panel .chr-portrait-button, .thr-sheet .chr-portrait-button',
      )
      if (button) button.click()
      else if (tries++ < focusFrames) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  const found = matches
    ? present
        .filter((p) => matches.has(p.id) && (mode === 'around' || spots.has(p.id)))
        .sort((a, b) => a.name.localeCompare(b.name))
    : []

  // RYT-240: a conversion, or a group entry turned into a faction, as one step of the map's undo.
  const runBatch = async (label: string, ops: BatchOp[]) => {
    const prior = draftsOf({
      threads: map.threads,
      memberships: chronicle.memberships,
      people: chronicle.people,
    })
    return actions.batch(label, (list) => applyBatch.mutateAsync(list), ops, prior)
  }
  const convert = async (keys: Set<string>) => {
    const plan = convertWith(keys)
    try {
      await runBatch(
        t('threads.convert.label'),
        conversionOps(plan, () => crypto.randomUUID()),
      )
      setConverting(false)
      undoNotice(
        t('threads.convert.done', { before: plan.before, after: plan.after }),
        () => undoRedo('undo'),
        true,
      )
    } catch (error) {
      failed(error)
    }
  }
  // A group entry turns into a faction inside the assistant, which offers its own Undo in place.
  const convertGroup = async (entry: Person) => {
    try {
      const done = await runBatch(
        t('threads.convert.groupLabel', { name: entry.name }),
        groupOps(entry, chronicle.memberships),
      )
      return async () => {
        try {
          await done.undo()
        } catch (error) {
          failed(error)
        }
      }
    } catch (error) {
      failed(error)
      return null
    }
  }

  return (
    <MapContext.Provider value={view}>
      <div
        ref={board}
        className="thr-board"
        data-view={mode}
        onKeyDown={closeOnEscape}
        onKeyDownCapture={(event) => {
          if (!event.key.startsWith('Arrow') && event.key !== 'Shift') saveKeys()
        }}
        onPointerDownCapture={saveKeys}
        onBlurCapture={saveKeys}
      >
        <ConvertNotice
          conversion={conversion}
          campaignId={campaign.id}
          onReview={() => setConverting(true)}
        >
          {/* F5 A: one line at a time, and only over the map it is about. */}
          {mode === 'map' && crossed && (
            <CrossedNotice
              campaignId={campaign.id}
              busy={busy}
              onRearrange={() => void rearrange()}
            />
          )}
        </ConvertNotice>
        <Toolbar
          episode={episode}
          latest={latest}
          onEpisode={onEpisode}
          viewMode={mode}
          onViewMode={(next) => {
            setViewMode(next)
            setListOpen(null)
            if (focused) focusOn(null)
          }}
          search={search}
          onSearch={(value) => {
            setSearch(value)
            setFindAt(-1)
            // One question at a time, in the map as in the list.
            if (value.trim()) setAsked(null)
          }}
          noMatch={matches !== null && matches.size === 0}
          found={found.length}
          foundAt={findAt}
          onFind={() => {
            // M7: Enter goes through the people found, one at a time, on the phone as on the tablet.
            if (found.length === 0) return
            const next = (findAt + 1) % found.length
            setFindAt(next)
            const person = found[next]!
            if (mode === 'around') return focusOn(person.id)
            const at = spots.get(person.id)!
            moved.current = true
            void flow.setCenter(at.x + personWidth / 2, at.y + monogramSize(person.size) / 2, {
              zoom: Math.max(flow.getZoom(), 0.8),
              duration: glide(300),
            })
          }}
          layers={layers}
          onLayers={setLayers}
          actions={actions}
          onUndoRedo={undoRedo}
          onRearrange={rearrange}
          arranging={busy}
          onAdd={(what) => {
            if (what === 'person' || what === 'faction') setNaming(what)
            else if (what === 'thread') setConnectFrom('any')
            else startDraft({ what, at: freeSpotNear(viewCentre(), takenSpots()), personId: null })
          }}
          phone={phone}
          shortcut={shortcut && shortcut.id !== focused?.id ? shortcut : null}
          onShortcut={(id) => focusOn(id)}
          news={
            mode !== 'around' && (
              <NewsLine
                episode={episode}
                news={news}
                only={only}
                onOnly={(what) => {
                  setAsked(what && { episode, what })
                  setPlotsOpen(what === 'plots' && mode === 'map')
                  setSearch('')
                  setFindAt(-1)
                }}
              />
            )
          }
          onReview={
            conversion.bundles.length > 0 || groupsToOffer.length > 0
              ? {
                  open: () => setConverting(true),
                  label:
                    conversion.bundles.length > 0
                      ? t('threads.convert.title')
                      : t('threads.convert.groups'),
                }
              : undefined
          }
        />
        <ConvertDialog
          opened={converting}
          conversion={conversion}
          people={people}
          kinds={kinds}
          memberships={chronicle.memberships}
          groups={groupsToOffer}
          phone={phone}
          plan={convertWith}
          onConvert={convert}
          onGroup={convertGroup}
          onClose={() => setConverting(false)}
        />
        {mode !== 'map' ? (
          <div className="thr-list-layout" data-detail={panel && !phone ? true : undefined}>
            {focused ? (
              <AroundPerson
                person={focused}
                onCentre={focusOn}
                onAll={() => focusOn(null)}
                entered={entered}
                onConnect={() => setConnectFrom(focused)}
              />
            ) : (
              <ThreadList
                people={present}
                plots={plots}
                party={party}
                homes={homes}
                asked={listOpen}
                search={search}
                only={only && { what: only, ids: news[only] }}
                onConnect={setConnectFrom}
                onResolve={resolvePlot}
              />
            )}
            {!phone && panel && (
              <aside ref={side} className="thr-side" tabIndex={-1}>
                {panel}
              </aside>
            )}
          </div>
        ) : (
          <div
            className="thr-frame"
            ref={frame}
            data-far={farView || undefined}
            data-many={areas.length > manyCards || undefined}
            data-ring={ringView || undefined}
            data-plots={(plotsOpen && !phone) || undefined}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes('application/x-rytta-person'))
                event.preventDefault()
            }}
            onDrop={(event) => {
              const id = event.dataTransfer.getData('application/x-rytta-person')
              const person = people.get(id)
              if (!person) return
              event.preventDefault()
              const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
              void place(person, {
                x: at.x - personWidth / 2,
                y: at.y - monogramSize(person.size) / 2,
              })
            }}
          >
            {/* Holds the keyboard for the few frames between a ring card and the zone it opens. */}
            <span ref={hold} tabIndex={-1} className="thr-focus-hold" />
            <div className="thr-canvas">
              {/* The phone's ring of zones stands at the top of the screen, so it comes first. */}
              {ringView && (
                <ZoneRing
                  zones={areas}
                  party={partyZone?.id ?? null}
                  counts={zoneCounts}
                  found={foundZones}
                  bundles={crossing}
                  origin={(zone) => {
                    const box = frame.current?.getBoundingClientRect()
                    if (!box) return null
                    const at = flow.flowToScreenPosition({
                      x: zone.x + zone.width / 2,
                      y: zone.y + zone.height / 2,
                    })
                    return { x: at.x - box.left, y: at.y - box.top }
                  }}
                  onPick={(zone) => void goToZone(zone)}
                  onKeyDown={onKeyDown}
                  onZoom={zoomAbout}
                />
              )}
              {/* M11: the zoom, the legend and the plots come before the map in the tab order. */}
              <Legend
                open={legendOpen}
                onToggle={() => setLegendOpen((o) => !o)}
                actions={actions}
                onFit={() => void fit()}
                hidden={hiddenKinds}
                onHidden={setHiddenKinds}
                plots={openPlots.length}
                plotsOpen={plotsOpen}
                folded={!wide || plotsOpen}
                counted={!wide}
                onPlots={togglePlots}
                offMap={phone ? unplaced.length : 0}
                onOffMap={() => setOffMapOpen(true)}
                shortcut={phone ? shortcut : null}
                onShortcut={focusOn}
              />
              {!phone && plotsOpen && (
                <aside className="thr-plots-col" aria-labelledby="thr-plots-title">
                  <header className="thr-plots-head">
                    <h2 id="thr-plots-title" className="thr-plots-title">
                      {t('threads.layer.plots')}
                    </h2>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size={44}
                      aria-label={t('common.close')}
                      onClick={() => setPlotsOpen(false)}
                    >
                      <X size={20} aria-hidden="true" />
                    </ActionIcon>
                  </header>
                  {plotList}
                </aside>
              )}
              <ReactFlow<MapNode, Edges>
                nodes={nodes}
                edges={built.edges}
                onNodesChange={onNodesChange}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodeDragStart={onNodeDragStart}
                onNodeDrag={onNodeDrag}
                onNodeDragStop={onNodeDragStop}
                onNodeClick={onNodeClick}
                onEdgeClick={(_, edge: Edge) =>
                  edge.type === 'thread' &&
                  open(
                    // A merged line opens its other end, whose card lists each of the threads.
                    (edge as ThreadEdge).data?.other
                      ? { kind: 'person', id: (edge as ThreadEdge).data!.other! }
                      : { kind: 'thread', id: (edge as ThreadEdge).data?.thread.id ?? edge.id },
                  )
                }
                onPaneClick={() => {
                  setRadial(null)
                  setPicking(null)
                }}
                onNodeContextMenu={(event, node) => {
                  if (node.type !== 'person') return
                  event.preventDefault()
                  openRadial(node.id, { x: event.clientX, y: event.clientY })
                }}
                onPaneContextMenu={(event) => {
                  event.preventDefault()
                  openRadial(null, { x: event.clientX, y: event.clientY })
                }}
                onConnect={onConnect}
                onKeyDownCapture={onArrow}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
                connectionMode={ConnectionMode.Loose}
                connectionRadius={36}
                forceColorMode={scheme}
                minZoom={zoomLimits.min}
                maxZoom={zoomLimits.max}
                zoomOnDoubleClick={false}
                deleteKeyCode={null}
                nodesFocusable
                nodesDraggable={!arranging}
                edgesFocusable={false}
                onlyRenderVisibleElements
                proOptions={{ hideAttribution: true }}
                aria-label={t('threads.mapLabel')}
                onMoveStart={(event) => {
                  // Moved by a hand; the map's own moves carry no event.
                  if (event) moved.current = true
                }}
                onMove={(_, viewport) => {
                  if (drawnView.current.ready) drawnView.current.view = viewport
                  scaleText(viewport.zoom)
                }}
                onInit={(instance) => {
                  // Drawn anew, it starts at its corner: back to where it was left.
                  const { view } = drawnView.current
                  drawnView.current.ready = true
                  if (view) void instance.setViewport(view)
                  scaleText(view?.zoom ?? instance.getZoom())
                }}
                ariaLabelConfig={{
                  'node.a11yDescription.default': t('threads.a11y.node'),
                  'node.a11yDescription.keyboardDisabled': t('threads.a11y.nodeFixed'),
                  'node.a11yDescription.ariaLiveMessage': () => t('threads.a11y.moved'),
                  'handle.ariaLabel': t('threads.dropOnPerson'),
                  'minimap.ariaLabel': t('threads.minimap'),
                }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={28}
                  size={1.4}
                  color="var(--thr-dot)"
                />
                {!phone && (
                  <MiniMap
                    pannable
                    zoomable
                    position="bottom-right"
                    className="thr-minimap"
                    nodeStrokeWidth={0}
                    nodeColor={(node) => (node.type === 'zone' ? 'transparent' : 'var(--thr-ink)')}
                    maskColor="var(--thr-mask)"
                  />
                )}
              </ReactFlow>
              {picking && (
                <div
                  className="thr-banner is-picking"
                  role="status"
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape' || event.defaultPrevented) return
                    if ((event.target as HTMLElement).closest('[aria-expanded="true"]')) return
                    event.preventDefault()
                    cancelPicking()
                  }}
                >
                  <span className="user-copy">
                    {t('threads.pickTarget', { name: people.get(picking)?.name ?? '' })}
                  </span>
                  {/* Anyone, also people out of sight. */}
                  <Select
                    className="thr-pick-search"
                    aria-label={t('threads.pickSearch')}
                    placeholder={t('threads.pickSearch')}
                    searchable
                    value={null}
                    data={present
                      .filter((p) => p.id !== picking)
                      .map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(id) => {
                      if (!id) return
                      setPicking(null)
                      void createThread(picking, id)
                    }}
                  />
                  <ActionIcon
                    ref={cancelPick}
                    variant="subtle"
                    color="gray"
                    size={44}
                    aria-label={t('common.cancel')}
                    onClick={cancelPicking}
                  >
                    <X size={20} aria-hidden="true" />
                  </ActionIcon>
                </div>
              )}
              {radial && (
                <RadialMenu
                  radial={radial}
                  person={radial.personId ? (people.get(radial.personId) ?? null) : null}
                  onClose={() => setRadial(null)}
                  onEdit={(id) => open({ kind: 'person', id })}
                  onPicture={openPortrait}
                  onThread={(id) => {
                    setRadial(null)
                    setPicking(id)
                    // The pick notice takes the focus, so Escape cancels it.
                    requestAnimationFrame(() => cancelPick.current?.focus())
                  }}
                  onFocus={(id) => focusOn(id)}
                  onCreate={(what, personId) => {
                    const at = personId
                      ? freeSpotNear(spots.get(personId) ?? radial.flow, takenSpots(), 150)
                      : radial.flow
                    startDraft({ what, at, personId })
                  }}
                  onFaction={() => {
                    setRadial(null)
                    setNaming('faction')
                  }}
                />
              )}
            </div>
            {!phone && unplaced.length > 0 && (
              <FootRow
                people={unplaced}
                onPlace={(person) => void place(person, freeSpotNear(viewCentre(), takenSpots()))}
              />
            )}
            {!phone && panel && (
              <aside ref={side} className="thr-panel" tabIndex={-1}>
                {panel}
              </aside>
            )}
          </div>
        )}
        {phone && (
          <PeekSheet
            opened={panel !== null}
            onClose={() => (draft ? setDraft(null) : open(null))}
            label={t('threads.sheet')}
            closeOnEscape={!sheet.held}
          >
            <SheetHold.Provider value={sheet.hold}>{panel}</SheetHold.Provider>
          </PeekSheet>
        )}
        {phone && (
          <Drawer
            opened={plotsOpen}
            onClose={() => setPlotsOpen(false)}
            position="bottom"
            size="auto"
            title={t('threads.layer.plots')}
            closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
            classNames={{ content: 'chr-sheet', title: 'chr-sheet-title' }}
          >
            {plotList}
          </Drawer>
        )}
        {phone && (
          <Drawer
            opened={offMapOpen && unplaced.length > 0}
            onClose={() => setOffMapOpen(false)}
            position="bottom"
            size="auto"
            title={t('threads.row')}
            closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
            classNames={{ content: 'chr-sheet', title: 'chr-sheet-title' }}
          >
            <FootRow
              people={unplaced}
              inSheet
              onPlace={(person) => {
                void place(person, freeSpotNear(viewCentre(), takenSpots()))
                if (unplaced.length <= 1) setOffMapOpen(false)
              }}
            />
          </Drawer>
        )}
        <ConnectDialog
          from={connectFrom}
          onClose={() => {
            // Opened from the Add menu, which is gone by now: focus goes back to Add.
            if (connectFrom === 'any') focusWhenReady('.thr-add', { leaving: '[role="dialog"]' })
            setConnectFrom(null)
          }}
          onCreate={(from, to, kind) => createThread(from, to, kind)}
        />
        <NewPerson
          initial={naming && ''}
          kind={naming ?? undefined}
          episode={episode}
          preset={null}
          onClose={() => setNaming(null)}
          onCreated={(id, name, { kind, faction }) => {
            setNaming(null)
            // H1 A: they wait near the middle of the view, clear of every frame, with their card open;
            // someone who joins a faction, beside its people.
            const mate =
              faction && [...homes].find(([p, h]) => h.faction === faction && spots.has(p))
            const at = mate
              ? freeSpotNear(spots.get(mate[0])!, takenSpots())
              : clearSpot(
                  viewCentre(),
                  kind === 'faction' ? emptyArea : { width: personWidth, height: 110 },
                  areas,
                  takenSpots(),
                )
            void actions
              .move(t('threads.label.place', { name }), [
                { person_id: id, x: tenth(at.x), y: tenth(at.y), before: null },
              ])
              .catch(failed)
            open({ kind: 'person', id })
          }}
        />
      </div>
    </MapContext.Provider>
  )
}

/** A short map notice, at the foot of the screen like the map's undo notice. Each one takes the
 * place of the one before, so steps undone or redone in a row never stack over the controls. */
let shortNotice: string | null = null
function hideShortNotice() {
  if (shortNotice) notifications.hide(shortNotice)
  shortNotice = null
}
function notificationsShow(message: string) {
  hideShortNotice()
  shortNotice = notifications.show({ message, autoClose: 3000, position: 'bottom-center' })
}

/**
 * H1: the floating toolbar. RYT-274, H8 A: what every visit uses (the moment, map or list, one's own
 * character, search, add) stays in sight; the rest waits in More tools, as on the phone.
 */
function Toolbar({
  episode,
  latest,
  onEpisode,
  viewMode,
  onViewMode,
  search,
  onSearch,
  noMatch,
  found,
  foundAt,
  onFind,
  layers,
  onLayers,
  actions,
  onUndoRedo,
  onRearrange,
  arranging,
  onAdd,
  phone,
  shortcut,
  onShortcut,
  news,
  onReview,
}: {
  phone: boolean
  /** H7 A: the reader's own character, or the party; on the phone it waits beside the map's keys. */
  shortcut: Person | null
  onShortcut: (personId: string) => void
  /** H3 A: what the episode brought, on a line of its own. */
  news: ReactNode
  /** RYT-240: opens the conversion assistant while there is something to convert. */
  onReview?: { open: () => void; label: string }
  episode: number
  latest: number
  onEpisode: (episode: number) => void
  /** Around one person neither is chosen. */
  viewMode: 'map' | 'list' | 'around'
  onViewMode: (mode: 'map' | 'list') => void
  search: string
  onSearch: (value: string) => void
  noMatch: boolean
  found: number
  foundAt: number
  onFind: () => void
  layers: Layers
  onLayers: (layers: Layers) => void
  actions: MapActions
  onUndoRedo: (which: 'undo' | 'redo', say?: (text: string) => boolean) => Promise<void>
  onRearrange: () => Promise<void>
  /** A write is in flight: Rearrange waits, so no revision goes stale. */
  arranging: boolean
  onAdd: (what: 'person' | 'faction' | 'thread' | 'sticky' | 'plot') => void
}) {
  const { t } = useTranslation()
  const [searching, setSearching] = useState(false)
  const undo = actions.undoLabel
    ? t('threads.undoNamed', { label: actions.undoLabel })
    : t('threads.undo')
  const redo = actions.redoLabel
    ? t('threads.redoNamed', { label: actions.redoLabel })
    : t('threads.redo')
  const addMenu = (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        {phone ? (
          <ActionIcon size={44} className="thr-add" aria-label={t('threads.add')}>
            <Plus size={20} aria-hidden="true" />
          </ActionIcon>
        ) : (
          <Button className="thr-add" leftSection={<Plus size={16} aria-hidden="true" />}>
            {t('threads.add')}
          </Button>
        )}
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<UserPlus size={16} aria-hidden="true" />}
          onClick={() => onAdd('person')}
        >
          {t('threads.add.person')}
        </Menu.Item>
        <Menu.Item
          leftSection={<Flag size={16} aria-hidden="true" />}
          onClick={() => onAdd('faction')}
        >
          {t('threads.add.faction')}
        </Menu.Item>
        <Menu.Item
          leftSection={<Spline size={16} aria-hidden="true" />}
          onClick={() => onAdd('thread')}
        >
          {t('threads.add.thread')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<StickyNote size={16} aria-hidden="true" />}
          onClick={() => onAdd('sticky')}
        >
          {t('threads.add.note')}
        </Menu.Item>
        <Menu.Item
          leftSection={<NotebookPen size={16} aria-hidden="true" />}
          onClick={() => onAdd('plot')}
        >
          {t('threads.add.plot')}
        </Menu.Item>
        {onReview && (
          <>
            <Menu.Divider />
            <Menu.Item leftSection={<Merge size={16} aria-hidden="true" />} onClick={onReview.open}>
              {onReview.label}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  )
  const viewSwitch = (
    <SegmentedControl
      aria-label={t('threads.view.label')}
      value={viewMode === 'around' ? '' : viewMode}
      onChange={(value) => onViewMode(value as 'map' | 'list')}
      data={[
        { value: 'map', label: t('threads.view.map') },
        { value: 'list', label: t('threads.view.list') },
      ]}
      fullWidth={phone}
    />
  )
  const layerChecks = (
    <Stack gap="sm" role="group" aria-label={t('threads.layers')}>
      {(['notes', 'milestones', 'zones'] as const).map((layer) => (
        <Checkbox
          key={layer}
          label={t(`threads.layer.${layer}`)}
          checked={layers[layer]}
          onChange={(event) => onLayers({ ...layers, [layer]: event.currentTarget.checked })}
        />
      ))}
    </Stack>
  )
  const searchField = (
    <TextInput
      className="thr-search"
      type="search"
      aria-label={t('threads.search')}
      placeholder={t('threads.searchPlaceholder')}
      leftSection={<Search size={16} aria-hidden="true" />}
      value={search}
      error={noMatch ? t('threads.searchNone') : undefined}
      rightSectionWidth={found > 0 ? (foundAt >= 0 ? '5rem' : '7rem') : undefined}
      rightSection={
        found > 0 ? (
          <span className="thr-search-count" aria-live="polite">
            {foundAt >= 0
              ? t('threads.searchAt', { at: foundAt + 1, count: found })
              : t('threads.searchFound', { count: found })}
          </span>
        ) : undefined
      }
      onChange={(event) => onSearch(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        onFind()
        if (phone && !noMatch) setSearching(false)
      }}
      data-autofocus={phone || undefined}
    />
  )

  const moreTools = (
    <MoreTools
      viewSwitch={phone ? viewSwitch : null}
      layerChecks={viewMode === 'map' ? layerChecks : null}
      undo={undo}
      redo={redo}
      actions={actions}
      onUndoRedo={onUndoRedo}
      onRearrange={onRearrange}
      arranging={arranging}
    />
  )
  // R5 A: on the phone the tools fit one row, so the map keeps the height of the screen.
  if (phone)
    return (
      <div className="thr-toolbar is-phone" role="toolbar" aria-label={t('threads.toolbar')}>
        <EpisodeStepper episode={episode} latest={latest} onChange={onEpisode} />
        <Popover
          opened={searching}
          onChange={setSearching}
          position="bottom"
          width="min(340px, calc(100vw - 24px))"
          withinPortal
          trapFocus
          returnFocus
        >
          <Popover.Target>
            <ActionIcon
              variant={search.trim() ? 'light' : 'default'}
              size={44}
              aria-label={t('threads.search')}
              aria-expanded={searching}
              onClick={() => setSearching((o) => !o)}
            >
              <Search size={20} aria-hidden="true" />
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown className="thr-phone-search">{searchField}</Popover.Dropdown>
        </Popover>
        {moreTools}
        {addMenu}
        {news}
      </div>
    )
  return (
    <div className="thr-toolbar" role="toolbar" aria-label={t('threads.toolbar')}>
      <EpisodeStepper episode={episode} latest={latest} onChange={onEpisode} />
      {/* Before the search, which grows and shrinks with the tools of each view: the switch stays
          under the finger that pressed it. */}
      {viewSwitch}
      {shortcut && (
        <Button
          variant="default"
          className="thr-shortcut"
          aria-label={t('threads.person.focus', { name: shortcut.name })}
          leftSection={<Monogram person={shortcut} />}
          onClick={() => onShortcut(shortcut.id)}
        >
          <span className="user-copy">{shortcut.name}</span>
        </Button>
      )}
      {searchField}
      <div className="thr-tools">
        {moreTools}
        {addMenu}
      </div>
      {news}
    </div>
  )
}

/** R5 A, H8 A: the other map tools in one sheet: view (on the phone), layers, undo and rearrange. */
function MoreTools({
  viewSwitch,
  layerChecks,
  undo,
  redo,
  actions,
  onUndoRedo,
  onRearrange,
  arranging,
}: {
  /** Null where the switch has a place of its own in the toolbar. */
  viewSwitch: ReactNode | null
  /** Null in the list, where the tools of the map change nothing in sight. */
  layerChecks: ReactNode | null
  undo: string
  redo: string
  actions: MapActions
  onUndoRedo: (which: 'undo' | 'redo', say?: (text: string) => boolean) => Promise<void>
  onRearrange: () => Promise<void>
  arranging: boolean
}) {
  const { t } = useTranslation()
  const [opened, setOpened] = useState(false)
  // n1: what Undo or Redo just did is said here, under its buttons, where no notice covers them.
  const [said, setSaid] = useState('')
  const row = useRef<HTMLDivElement>(null)
  // Read when a step comes back from the server, which may be after More tools has closed.
  const open = useRef(false)
  const toggle = (next: boolean) => {
    open.current = next
    setOpened(next)
    setSaid('')
    // Its own line says what Undo or Redo did; a notice from before would cover its last row.
    if (next) hideShortNotice()
  }
  const rearrange = () => {
    if (arranging) return
    toggle(false)
    void onRearrange()
  }
  const step = async (which: 'undo' | 'redo') => {
    await onUndoRedo(which, (text) => {
      if (!open.current) return false
      // Emptied for a moment first, so a screen reader says a step with the same name again.
      setSaid('')
      setTimeout(() => open.current && setSaid(text), 100)
      return true
    })
    // The button pressed turns off after the last step: the keyboard goes to the other one.
    // It may take a few frames to turn off.
    let tries = 0
    const look = () => {
      if (!open.current) return
      if (focusLost())
        row.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
      else if (tries++ < focusFrames) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  return (
    <Popover
      opened={opened}
      onChange={toggle}
      position="bottom-end"
      width="min(300px, calc(100vw - 24px))"
      withinPortal
      trapFocus
      returnFocus
    >
      <Popover.Target>
        <ActionIcon
          variant="default"
          size={44}
          aria-label={t('threads.more')}
          aria-expanded={opened}
          onClick={() => toggle(!opened)}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown aria-label={t('threads.more')} role="dialog">
        <Stack gap="md" className="thr-more">
          {viewSwitch}
          {layerChecks && (
            <section className="thr-more-part" aria-labelledby="thr-more-layers">
              <Text id="thr-more-layers" className="thr-more-title">
                {t('threads.layers')}
              </Text>
              {layerChecks}
            </section>
          )}
          <div className="thr-more-part">
            <div className="thr-more-row" ref={row}>
              <Button
                variant="default"
                px="sm"
                leftSection={<Undo2 size={16} aria-hidden="true" />}
                aria-label={undo}
                disabled={!actions.undoLabel}
                onClick={() => void step('undo')}
              >
                {t('threads.undo')}
              </Button>
              <Button
                variant="default"
                px="sm"
                leftSection={<Redo2 size={16} aria-hidden="true" />}
                aria-label={redo}
                disabled={!actions.redoLabel}
                onClick={() => void step('redo')}
              >
                {t('threads.redo')}
              </Button>
            </div>
            <Text role="status" size="sm" className="thr-more-said user-copy">
              {said}
            </Text>
          </div>
          {layerChecks && (
            <Button
              variant="subtle"
              justify="flex-start"
              fullWidth
              px="sm"
              className="thr-more-option"
              leftSection={<LayoutGrid size={16} aria-hidden="true" />}
              data-disabled={arranging || undefined}
              aria-disabled={arranging || undefined}
              onClick={rearrange}
            >
              {t('threads.rearrange')}
            </Button>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

/**
 * H1 and H3 A: the zoom, the kinds of thread as the map's filter (a tap shows or hides a kind,
 * its ⋯ offers "Only this" and its editor) and, beside them, the open plots and who is still
 * off the map.
 */
function Legend({
  open,
  onToggle,
  actions,
  onFit,
  hidden,
  onHidden,
  plots,
  plotsOpen,
  folded,
  counted,
  onPlots,
  offMap,
  onOffMap,
  shortcut,
  onShortcut,
}: {
  open: boolean
  onToggle: () => void
  actions: MapActions
  onFit: () => void
  hidden: Set<string>
  onHidden: (hidden: Set<string>) => void
  plots: number
  plotsOpen: boolean
  /** R26-S1, RYT-272: beside the open column of plots, and always under 62em, the keys are only their
   * icons in a strip beside the zoom buttons: with their words they would cover the people. */
  folded: boolean
  /** The icon carries its count: how many plots, how many off the map, how many kinds hidden. */
  counted: boolean
  onPlots: () => void
  offMap: number
  onOffMap: () => void
  /** H7 A, the phone: one's own character, a tap away without taking the toolbar's one row. */
  shortcut: Person | null
  onShortcut: (personId: string) => void
}) {
  const { t } = useTranslation()
  const view = useMapView()
  const flow = useReactFlow()
  const failed = useMapSaveFailed()
  const [canHover] = useState(hovers)
  const create = async () => {
    const names = new Set(view.map.kinds.map((k) => k.name.toLowerCase()))
    let name = t('threads.kind.new')
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${t('threads.kind.new')} ${n}`
    const id = crypto.randomUUID()
    try {
      await actions.change(t('threads.label.kind', { name }), 'kind', id, null, null, {
        name,
        colour: palette[view.map.kinds.length % palette.length]!,
        stroke: 'solid',
        width: 2,
        arrow: 'none',
        icon: null,
        position: Math.min(999, view.map.kinds.length),
      })
      view.open({ kind: 'kind', id })
    } catch (error) {
      failed(error)
    }
  }
  const uses = new Map<string, number>()
  for (const thread of view.map.threads)
    if (threadMoment(thread, view.episode) === 'active')
      uses.set(thread.kind_id, (uses.get(thread.kind_id) ?? 0) + 1)
  const toggle = (id: string) => {
    const next = new Set(hidden)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onHidden(next)
  }
  return (
    <div className="thr-legend-dock">
      <div className="thr-zoom" role="group" aria-label={t('threads.zoom')}>
        <Tooltip label={t('threads.zoomIn')} position="right" disabled={!canHover}>
          <ActionIcon
            variant="default"
            className="thr-zoom-step"
            size={44}
            aria-label={t('threads.zoomIn')}
            onClick={() => void flow.zoomIn({ duration: glide(150) })}
          >
            <Plus size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t('threads.zoomOut')} position="right" disabled={!canHover}>
          <ActionIcon
            variant="default"
            className="thr-zoom-step"
            size={44}
            aria-label={t('threads.zoomOut')}
            onClick={() => void flow.zoomOut({ duration: glide(150) })}
          >
            <Minus size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t('threads.fit')} position="right" disabled={!canHover}>
          <ActionIcon variant="default" size={44} aria-label={t('threads.fit')} onClick={onFit}>
            <Maximize size={18} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      </div>
      <div className="thr-dock-stack">
        <section
          className="thr-legend"
          data-open={open || undefined}
          aria-labelledby="thr-legend-title"
        >
          <Tooltip
            label={
              hidden.size > 0
                ? t('threads.legendHidden', { count: hidden.size })
                : t('threads.legend')
            }
            position="right"
            disabled={!folded || open || !canHover}
          >
            <button
              type="button"
              id="thr-legend-title"
              className={
                folded || !open ? 'thr-legend-toggle btn btn-leather' : 'thr-legend-toggle'
              }
              data-folded={folded || undefined}
              data-filtered={hidden.size > 0 || undefined}
              aria-expanded={open}
              aria-controls="thr-legend-list"
              onClick={onToggle}
            >
              {folded && hidden.size > 0 ? (
                <ListFilter size={18} aria-hidden="true" />
              ) : (
                <Spline size={folded ? 18 : 16} aria-hidden="true" />
              )}
              <span className={folded ? 'visually-hidden' : undefined}>
                {hidden.size > 0
                  ? t('threads.legendHidden', { count: hidden.size })
                  : t('threads.legend')}
              </span>
              {counted && hidden.size > 0 && <DockCount count={hidden.size} />}
            </button>
          </Tooltip>
          {open && (
            <div id="thr-legend-list">
              {/* Folded, the list opens beside its button, which stays put. */}
              {folded && (
                <p className="thr-legend-caption" aria-hidden="true">
                  {hidden.size > 0
                    ? t('threads.legendHidden', { count: hidden.size })
                    : t('threads.legend')}
                </p>
              )}
              <ul className="thr-legend-list">
                {view.map.kinds.map((kind) => {
                  const off = hidden.has(kind.id)
                  return (
                    <li key={kind.id} className="thr-legend-item">
                      <button
                        type="button"
                        className="thr-legend-row"
                        aria-pressed={!off}
                        data-off={off || undefined}
                        onClick={() => toggle(kind.id)}
                      >
                        <LineSample kind={kind} />
                        <span className="user-copy">{kind.name}</span>
                        <span className="thr-legend-count">{uses.get(kind.id) ?? 0}</span>
                      </button>
                      <Menu position="right-start" withinPortal>
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size={44}
                            aria-label={t('threads.kind.more', { name: kind.name })}
                          >
                            <Ellipsis size={18} aria-hidden="true" />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item
                            leftSection={<Eye size={16} aria-hidden="true" />}
                            onClick={() =>
                              onHidden(
                                new Set(
                                  view.map.kinds.filter((k) => k.id !== kind.id).map((k) => k.id),
                                ),
                              )
                            }
                          >
                            {t('threads.kind.only')}
                          </Menu.Item>
                          {hidden.size > 0 && (
                            <Menu.Item
                              leftSection={<Check size={16} aria-hidden="true" />}
                              onClick={() => onHidden(new Set())}
                            >
                              {t('threads.kind.showAll')}
                            </Menu.Item>
                          )}
                          <Menu.Item
                            leftSection={<Pencil size={16} aria-hidden="true" />}
                            onClick={() => view.open({ kind: 'kind', id: kind.id })}
                          >
                            {t('threads.kind.editShort')}
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    </li>
                  )
                })}
              </ul>
              {hidden.size > 0 && (
                <button
                  type="button"
                  className="thr-legend-add"
                  onClick={() => onHidden(new Set())}
                >
                  <EyeOff size={16} aria-hidden="true" />
                  {t('threads.kind.showAll')}
                </button>
              )}
              <button type="button" className="thr-legend-add" onClick={() => void create()}>
                <Plus size={16} aria-hidden="true" />
                {t('threads.newKind')}
              </button>
            </div>
          )}
        </section>
        <div className="thr-dock-row">
          <Tooltip
            label={t('threads.plots.toggle', { count: plots })}
            position="right"
            disabled={!folded || !canHover}
          >
            <button
              type="button"
              className="thr-dock-button btn btn-leather"
              data-folded={folded || undefined}
              aria-expanded={plotsOpen}
              onClick={onPlots}
            >
              <NotebookPen size={folded ? 18 : 16} aria-hidden="true" />
              <span className={folded ? 'visually-hidden' : undefined}>
                {t('threads.plots.toggle', { count: plots })}
              </span>
              {counted && <DockCount count={plots} />}
            </button>
          </Tooltip>
          {offMap > 0 && (
            <button
              type="button"
              className="thr-dock-button btn btn-leather"
              data-folded
              onClick={onOffMap}
            >
              <Users size={18} aria-hidden="true" />
              <span className="visually-hidden">{t('threads.offMap', { count: offMap })}</span>
              <DockCount count={offMap} />
            </button>
          )}
          {shortcut && (
            <button
              type="button"
              className="thr-dock-button btn btn-leather"
              data-folded
              aria-label={t('threads.person.focus', { name: shortcut.name })}
              onClick={() => onShortcut(shortcut.id)}
            >
              <Monogram person={shortcut} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** The figure beside a folded key's icon; the key's name already says it. */
function DockCount({ count }: { count: number }) {
  return (
    <span className="tabular" aria-hidden="true">
      {count}
    </span>
  )
}

/** A person the keyboard reaches in the row, which scrolls sideways, is brought whole into its
 * view with its focus ring (3 px at 3 px); only the row scrolls, never the page (R40-M1). A press
 * focuses it too, but the row stays still under it, or the press would miss (R41-M1). */
function keepInRow(button: HTMLElement) {
  const list = button.closest('.thr-row-list')
  if (!list || !button.matches(':focus-visible')) return
  const at = button.getBoundingClientRect()
  const room = list.getBoundingClientRect()
  const ring = 6
  // Whole pixels, rounded away: WebKit keeps scrollLeft whole and would stop short (R41-O1).
  if (at.left - ring < room.left) list.scrollLeft -= Math.ceil(room.left - (at.left - ring))
  else if (at.right + ring > room.right) list.scrollLeft += Math.ceil(at.right + ring - room.right)
}

/** H4 B: people not on the map wait at its foot; a tap places them, a drag drops them. In the
 * phone's sheet, whose title names them, the row gives its width to the people (R39-M1). */
function FootRow({
  people,
  onPlace,
  inSheet = false,
}: {
  people: Person[]
  onPlace: (person: Person) => void
  inSheet?: boolean
}) {
  const { t } = useTranslation()
  const list = (
    <ul className="thr-row-list">
      {people
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((person) => (
          <li key={person.id}>
            <button
              type="button"
              className="thr-row-person"
              draggable
              aria-label={t('threads.row.place', { name: person.name })}
              onDragStart={(event) => {
                event.dataTransfer.setData('application/x-rytta-person', person.id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onClick={() => onPlace(person)}
              onFocus={(event) => keepInRow(event.currentTarget)}
            >
              <Monogram person={person} />
              <span className="user-copy">{person.name}</span>
            </button>
          </li>
        ))}
    </ul>
  )
  if (inSheet) return <div className="thr-row">{list}</div>
  return (
    <section className="thr-row" aria-labelledby="thr-row-title">
      <h2 id="thr-row-title" className="thr-row-title">
        {t('threads.row')}
      </h2>
      {list}
    </section>
  )
}

/** RYT-215: a long press opens five actions around the finger; on the map's paper, three to add. */
function RadialMenu({
  radial,
  person,
  onClose,
  onEdit,
  onPicture,
  onThread,
  onFocus,
  onCreate,
  onFaction,
}: {
  radial: Radial
  person: Person | null
  onClose: () => void
  onEdit: (id: string) => void
  onPicture: (id: string) => void
  onThread: (id: string) => void
  onFocus: (id: string) => void
  onCreate: (what: 'sticky' | 'plot', personId: string | null) => void
  onFaction: () => void
}) {
  const { t } = useTranslation()
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  const items = person
    ? [
        {
          key: 'edit',
          icon: Pencil,
          label: t('threads.radial.edit'),
          run: () => onEdit(person.id),
        },
        {
          key: 'thread',
          icon: Spline,
          label: t('threads.radial.thread'),
          run: () => onThread(person.id),
        },
        {
          key: 'picture',
          icon: ImageIcon,
          label: t('threads.radial.picture'),
          run: () => onPicture(person.id),
        },
        {
          key: 'note',
          icon: StickyNote,
          label: t('threads.radial.note'),
          run: () => onCreate('sticky', person.id),
        },
        {
          key: 'focus',
          icon: Crosshair,
          label: t('threads.radial.focus'),
          run: () => onFocus(person.id),
        },
      ]
    : [
        {
          key: 'note',
          icon: StickyNote,
          label: t('threads.add.note'),
          run: () => onCreate('sticky', null),
        },
        {
          key: 'faction',
          icon: Flag,
          label: t('threads.add.faction'),
          run: onFaction,
        },
        {
          key: 'plot',
          icon: NotebookPen,
          label: t('threads.add.plot'),
          run: () => onCreate('plot', null),
        },
      ]
  const radius = 78
  // m3: the fan stays inside the map, however near its edge the press was.
  const room = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(radial.at)
  useLayoutEffect(() => {
    const frame = room.current?.parentElement?.getBoundingClientRect()
    if (!frame) return
    const reach = radius + 34
    setAt({
      x: Math.min(Math.max(radial.at.x, reach), frame.width - reach),
      y: Math.min(Math.max(radial.at.y, reach), frame.height - 34 - radius * 0.4),
    })
  }, [radial.at])
  return (
    <>
      <button
        type="button"
        className="thr-radial-scrim"
        aria-label={t('common.close')}
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        ref={room}
        className="thr-radial"
        role="menu"
        aria-label={person ? t('threads.radial.label', { name: person.name }) : t('threads.add')}
        style={{ left: at.x, top: at.y }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
            return
          }
          // m3: arrows and Home/End move between the items, as in any menu.
          const keys: Record<string, number> = {
            ArrowRight: 1,
            ArrowDown: 1,
            ArrowLeft: -1,
            ArrowUp: -1,
          }
          const buttons = [
            ...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
          ]
          const now = buttons.indexOf(document.activeElement as HTMLElement)
          let next: number | null = null
          if (event.key in keys) next = (now + keys[event.key]! + buttons.length) % buttons.length
          else if (event.key === 'Home') next = 0
          else if (event.key === 'End') next = buttons.length - 1
          if (next === null) return
          event.preventDefault()
          event.stopPropagation()
          buttons[next]?.focus()
        }}
      >
        {items.map((item, index) => {
          // The items fan over the top half first, so a thumb does not hide them.
          const angle = -Math.PI / 2 + (index - (items.length - 1) / 2) * (Math.PI / 3.2)
          const Icon = item.icon
          return (
            <button
              key={item.key}
              ref={index === 0 ? first : undefined}
              type="button"
              role="menuitem"
              className="thr-radial-item"
              data-radial={item.key}
              style={{
                transform: `translate(${Math.cos(angle) * radius}px, ${Math.sin(angle) * radius}px)`,
              }}
              onClick={() => {
                onClose()
                item.run()
              }}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
