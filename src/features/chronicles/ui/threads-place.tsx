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
  SquareDashed,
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
import type { Chronicle, Person } from '../domain/chronicle'
import { dimmedMembers, factionFrames, foldThreads, type MemberState } from '../domain/faction-map'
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
import { NewsLine } from './thread-news'
import { useOwnCharacter } from './use-own-character'
import { SheetHold, useSheetHolds } from './sheet-hold'
import {
  centreZoneId,
  orbitLayout,
  partyZoneId,
  zoneForArrange,
  type OrbitPerson,
} from '../domain/orbit-layout'
import {
  changedByOthers,
  freeSpotIn,
  freeSpotNear,
  inZone,
  palette,
  personMatches,
  playerMap,
  plotDraft,
  plotZone,
  plotsAt,
  tenth,
  threadMoment,
  zoneAt,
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
import type { Box, BundleEdge, MapNode, ThreadEdge, LinkEdge } from './thread-nodes'
import { ConnectDialog, NewElementEditor, PanelFor, PersonLead } from './thread-panels'
import { PlotList } from './thread-plots'
import { PeekSheet, peekShare } from './peek-sheet'
import { edgeTypes, nodeTypes } from './thread-types'
import { useMapSaveFailed, zoneCountWords } from './thread-words'
import { useNoticeClearance } from './use-notice-clearance'
import { apart, bestFit, clearOf, facesReady } from './fit-view'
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
const farIn = 0.3
const farOut = 0.34
/** Fitting never goes further out than this, so a compact map reads when it opens. */
const fitMinZoom = 0.3
/** With zones, far away they read as cards: a whole orbit of zones may fit further out. */
const cardsMinZoom = 0.2
/** Tooltips are for pointers that hover; on touch they stick after a tap (m4). */
const hovers = () => window.matchMedia('(hover: hover)').matches
/** A view change animates for `ms`, or jumps when the reader asked for reduced motion. */
const glide = (ms: number) =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms
const panelKinds: PanelKind[] = ['person', 'thread', 'kind', 'sticky', 'zone', 'plot']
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
        serverZones={query.data.zones}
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
type Draft = { what: 'sticky' | 'zone' | 'plot'; at: Point; personId: string | null }
type Edges = ThreadEdge | LinkEdge | BundleEdge

function ThreadsBoard({
  map,
  serverZones,
  chronicle,
  episode,
  latest,
  onEpisode,
}: {
  map: ThreadMap
  /** Every zone the caller's real role reads: what the server carries by, even in a preview. */
  serverZones: ThreadMap['zones']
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
  const [search, setSearch] = useState('')
  const [layers, setLayers] = useState<Layers>(allLayers)
  const [connectFrom, setConnectFrom] = useState<Person | 'any' | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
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
  // H3: someone with threads but no spot is drawn at a computed one, in their zone or beside a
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
    const zones = map.zones
    for (const person of waiting) {
      const named = zoneForArrange(null, person.place, zones)
      const zone = zones.find((z) => z.id === named)
      const partner = map.threads
        .filter((x) => x.from_person === person.id || x.to_person === person.id)
        .map((x) => result.get(x.from_person === person.id ? x.to_person : x.from_person))
        .find(Boolean)
      const spot = zone
        ? freeSpotIn(zone, taken)
        : freeSpotNear(partner ?? taken[0] ?? { x: 0, y: 0 }, taken)
      taken.push(spot)
      result.set(person.id, spot)
    }
    return result
  }, [chronicle.memberships, map.positions, map.threads, map.zones, off, present])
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
  // RYT-239: each faction's frame, banner and members at this episode.
  const frames = useMemo(
    () =>
      factionFrames({
        people: present,
        memberships: chronicle.memberships,
        zones: map.zones,
        spots,
        episode,
        nodeWidth: personWidth,
        markOf: (id) => monogramSize(people.get(id)?.size ?? 2),
      }),
    [chronicle.memberships, episode, map.zones, people, present, spots],
  )
  // Members standing in a faction's frame who are not in it at this episode, with why.
  const away = useMemo(() => {
    const result = new Map<string, MemberState>()
    const centreOf = (id: string) => {
      const at = spots.get(id)
      const person = people.get(id)
      return at && person
        ? { x: at.x + personWidth / 2, y: at.y + monogramSize(person.size) / 2 }
        : undefined
    }
    for (const frame of frames)
      for (const [id, at] of dimmedMembers(frame, map.zones, centreOf))
        if (!result.has(id)) result.set(id, at)
    return result
  }, [frames, map.zones, people, spots])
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
  const unplaced = present.filter((p) => !spots.has(p.id) && !framed.has(p.id))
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
  // The zone a person stands in, by the centre of their mark.
  const zoneOf = useCallback(
    (id: string) => {
      const at = spots.get(id)
      const person = people.get(id)
      if (!at || !person) return null
      const point = { x: at.x + personWidth / 2, y: at.y + monogramSize(person.size) / 2 }
      return zoneAt(map.zones, point)?.id ?? null
    },
    [map.zones, people, spots],
  )
  // A faction stands where its banner hangs, so the threads that end at it count between zones.
  const bundleZoneOf = useCallback(
    (id: string) => {
      const frame = frames.find((f) => f.faction.id === id)
      if (!frame) return zoneOf(id)
      const inside = frame.members.find((m) => m.at.state === 'in' && zoneOf(m.personId) !== null)
      return frame.zoneId ?? (inside ? zoneOf(inside.personId) : null)
    },
    [frames, zoneOf],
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
    for (const zone of map.zones) at(zone.id)
    if (!only || only === 'people')
      for (const person of present) {
        const zone = only && !news.people.has(person.id) ? null : zoneOf(person.id)
        if (zone) at(zone).people = (at(zone).people ?? 0) + 1
      }
    if (!only || only === 'plots')
      for (const plot of openPlots) {
        const zone = only && !news.plots.has(plot.id) ? null : plotZone(plot, zoneOf, map.zones)
        if (zone) at(zone).plots++
      }
    if (only === 'threads')
      for (const thread of drawn)
        if (news.threads.has(thread.id))
          for (const zone of new Set([thread.from_person, thread.to_person].map(bundleZoneOf)))
            if (zone) at(zone).threads = (at(zone).threads ?? 0) + 1
    return counts
  }, [bundleZoneOf, drawn, map.zones, news, only, openPlots, present, zoneOf])
  // Far away the search shows which zones hold whom it finds; the news, which hold any of it.
  const foundZones = useMemo(() => {
    if (matches)
      return new Set([...matches].map(bundleZoneOf).filter((id): id is string => id !== null))
    if (!only) return null
    const some = [...zoneCounts].filter(([, count]) => count.people || count.plots || count.threads)
    return new Set(some.map(([id]) => id))
  }, [bundleZoneOf, matches, only, zoneCounts])
  // And between them, the lines of the threads in sight.
  const crossing = useMemo(
    () =>
      zoneBundles(
        !only ? drawn : only === 'threads' ? drawn.filter((x) => news.threads.has(x.id)) : [],
        bundleZoneOf,
      ),
    [bundleZoneOf, drawn, news, only],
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
  const farView = far && layers.zones && map.zones.length > 0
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
    const marks: Point[] = []
    for (const person of chronicle.people) {
      const at = spots.get(person.id)
      if (!at || person.archived || person.kind === 'faction' || (person.dm_only && !map.dm))
        continue
      const mark = monogramSize(person.size)
      const centre = { x: at.x + personWidth / 2, y: at.y + mark / 2 }
      marks.push(centre)
      list.push({
        id: person.id,
        zone: zoneForArrange(centre, person.place, map.zones),
        party: !!person.played_by.trim(),
        mark,
      })
    }
    const threads = map.threads.map((x) => ({ from: x.from_person, to: x.to_person }))
    return { people: list, marks, threads }
  }, [chronicle.people, map.dm, map.threads, map.zones, spots])
  // The zone the party stands in: the one holding most people a player plays (R6 A). Rearrange
  // puts it in the centre.
  const partyZone = useMemo(() => {
    const id = partyZoneId(orbit.people, orbit.threads)
    return map.zones.find((zone) => zone.id === id) ?? null
  }, [map.zones, orbit])
  // The map's nodes and edges at this episode, through the layers that are on.
  const resizeZone = useCallback(
    (zone: ThreadMap['zones'][number], box: Box) => {
      const before = {
        name: zone.name,
        colour: zone.colour,
        x: zone.x,
        y: zone.y,
        width: zone.width,
        height: zone.height,
      }
      void actions
        .change(t('threads.label.zone'), 'zone', zone.id, zone.revision, before, {
          ...before,
          x: tenth(box.x),
          y: tenth(box.y),
          width: tenth(Math.max(80, box.width)),
          height: tenth(Math.max(80, box.height)),
        })
        .catch(failed)
    },
    [actions, failed, t],
  )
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
      for (const zone of map.zones)
        nodes.push({
          id: zone.id,
          type: 'zone',
          position: { x: zone.x, y: zone.y },
          data: { zone },
          width: zone.width,
          height: zone.height,
          zIndex: farView ? 1 : -1,
          dragHandle: '.thr-zone-label',
          ariaLabel: zone.name,
          className: farView ? 'thr-zone-node is-far' : 'thr-zone-node',
        })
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
        // Far away a zone's card stands for its people; whoever is in no zone stays in sight.
        hidden: (farView && zoneOf(person.id) !== null) || hiddenByFold.has(person.id),
      })
    }
    // RYT-239: a faction's banner on its frame's top edge, or the faction folded in its middle.
    for (const frame of frames) {
      const { faction, banner } = frame
      if (!banner) continue
      const members = foldedMembers.get(faction.id)
      const zone = frame.zoneId ? map.zones.find((z) => z.id === frame.zoneId) : undefined
      const box = zone ?? frame.box
      if (frame.box && !members && layers.zones)
        nodes.push({
          id: `frame-${faction.id}`,
          type: 'frame',
          position: { x: frame.box.x, y: frame.box.y },
          data: { colour: frame.colour },
          width: frame.box.width,
          height: frame.box.height,
          zIndex: -1,
          selectable: false,
          draggable: false,
          focusable: false,
          hidden: farView,
        })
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
        draggable: false,
        // Above its zone even when the zone is selected (React Flow lifts a selected node by 1000),
        // so the zone's edge never crosses the pennant.
        zIndex: 1005,
        ariaLabel: [
          faction.name,
          t('threads.faction.members', {
            count: frame.members.filter((m) => m.at.state === 'in').length,
          }),
          ...(members ? [t('threads.faction.folded')] : []),
        ].join(', '),
        // Far away the zones' cards stand for the factions whose people are in them.
        hidden: farView && bundleZoneOf(faction.id) !== null,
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
      const zone = zoneOf(thread.from_person)
      return zone !== null && zone === zoneOf(thread.to_person)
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
    away,
    awayLabel,
    bundleZoneOf,
    crossing,
    farView,
    foldedMembers,
    frames,
    highlight,
    layers,
    map.stickies,
    map.zones,
    openPlot,
    people,
    present,
    spots,
    t,
    target,
    partyZone,
    drawn,
    zoneOf,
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
      node.type !== 'frame' &&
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
        const focusable = walkable(node) ? node.id === tabStop : node.type === 'zone' && !farView
        const old = before.get(node.id)
        if (!old) return { ...node, focusable }
        return old.dragging
          ? { ...node, focusable, position: old.position, dragging: true, selected: old.selected }
          : { ...node, focusable, selected: old.selected, measured: old.measured }
      })
    },
    [built.nodes, farView, tabStop, walkable],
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
    async (zone: ThreadMap['zones'][number], duration: number) => {
      const legible = 0.45
      const { x, y, width, height } = zone
      // The phone's dock and banner leave the map's edges as they are.
      const clear = fitRoom(
        wide,
        board.current,
        phone ? { ...fitUsual, besideZoom: false } : undefined,
      )
      await flow.fitBounds(
        { x, y, width, height },
        // The zone's name stands on its top edge, half above it.
        { padding: px({ ...clear, top: clear.top + 24 }), duration },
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
  // R27-S2: far away the zone cards keep their size on screen, so zones laid close together may
  // bring two over each other: they step apart (fit-view.ts `apart`, as Fit foresees) whenever the
  // view or the map moves. The shift is set on each card, in map units at the zoom of the moment.
  useEffect(() => {
    const root = frame.current?.querySelector<HTMLElement>('.react-flow__viewport')
    if (!far || !root) return
    let queued = 0
    const spread = () => {
      queued = 0
      const zoom = flow.getViewport().zoom
      const cards = [...root.querySelectorAll<HTMLElement>('.thr-zone-card')].filter(
        (card) => card.offsetWidth > 0,
      )
      cards.forEach((card) => sizes.observe(card))
      const now = (card: HTMLElement, axis: 'x' | 'y') =>
        (parseFloat(card.style.getPropertyValue(`--thr-card-d${axis}`)) || 0) * zoom
      const boxes = cards.map((card) => {
        const box = card.getBoundingClientRect()
        const x = now(card, 'x')
        const y = now(card, 'y')
        return {
          left: box.left - x,
          top: box.top - y,
          right: box.right - x,
          bottom: box.bottom - y,
        }
      })
      const shifts = apart(boxes)
      shifts.forEach((shift, i) => {
        cards[i]!.style.setProperty('--thr-card-dx', `${shift.x / zoom}px`)
        cards[i]!.style.setProperty('--thr-card-dy', `${shift.y / zoom}px`)
      })
      // R28-S1: a card stepped off its zone may lie over another zone, whose fill would paint over
      // it and take its taps: that zone's node goes below the card's.
      const nodes = cards.map((card) => card.closest<HTMLElement>('.react-flow__node'))
      const fills = nodes.map((node) => node?.querySelector('.thr-zone')?.getBoundingClientRect())
      const over = boxes.map((box, i) => {
        const at = {
          left: box.left + shifts[i]!.x,
          top: box.top + shifts[i]!.y,
          right: box.right + shifts[i]!.x,
          bottom: box.bottom + shifts[i]!.y,
        }
        return fills.flatMap((fill, j) =>
          j !== i &&
          fill &&
          at.left < fill.right &&
          fill.left < at.right &&
          at.top < fill.bottom &&
          fill.top < at.bottom
            ? [j]
            : [],
        )
      })
      const level = cards.map(() => 0)
      for (let round = 0; round < cards.length; round++)
        over.forEach((below, i) =>
          below.forEach((j) => (level[i] = Math.max(level[i]!, level[j]! + 1))),
        )
      nodes.forEach((node, i) => {
        const z = String(1 + Math.min(level[i]!, cards.length))
        if (node && node.style.zIndex !== z) node.style.zIndex = z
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
  }, [far, flow, built])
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
    async (zone: ThreadMap['zones'][number]) => {
      // What has the keyboard now (the ring's card, the zone): moved on unless the user moves it.
      // A ring card goes away with the ring: the keyboard waits on the map meanwhile.
      if (document.activeElement?.closest('.thr-ring')) hold.current?.focus({ preventScroll: true })
      const from = document.activeElement
      moved.current = true
      // People and notes far away are hidden, not gone: they are shown once the zone is near.
      const first = flow
        .getNodes()
        .filter((n) => (n.type === 'person' || n.type === 'sticky') && inZone(zone, nodeCentre(n)))
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0]
      if (first) setRoving(first.id)
      await showZone(zone, glide(300))
      // The ring has gone by now; the node, else the zone, else the map's tab stop.
      refocus(first ? [first.id, zone.id] : [zone.id], { from })
    },
    [flow, refocus, showZone],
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
      const cards = layers.zones && map.zones.length > 0
      const bounds = flow.getNodesBounds(framed.length > 0 ? framed : all)
      const least = cards ? cardsMinZoom : fitMinZoom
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
      } else
        await flow.setViewport(
          bestFit({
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
          }),
          { duration },
        )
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
      map.zones.length,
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
    } else if (target.kind === 'zone') rect = map.zones.find((x) => x.id === target.id) ?? null
    else if (target.kind === 'plot') {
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
    what: 'sticky' | 'zone' | 'plot',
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
      else if (what === 'zone')
        await actions.change(t('threads.label.zone'), 'zone', id, null, null, {
          name: text,
          colour: palette[map.zones.length % palette.length]!,
          x,
          y,
          width: 520,
          height: 360,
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
  // O3 A: one action. Everyone the viewer has, with a spot or a zone, is placed around the party
  // zone with its plots; the server carries what a zone holds and what the viewer cannot see.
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
    // The centre zone stays where it is, so the map does not jump.
    const centre = map.zones.find((z) => z.id === centreZoneId(people, map.zones, threads))
    const layout = orbitLayout({
      people,
      zones: map.zones.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
      threads,
      plots: map.plots
        .filter((p) => p.people.length > 0)
        .map((p) => ({ id: p.id, people: p.people })),
      anchor: centre
        ? { x: centre.x + centre.width / 2, y: centre.y + centre.height / 2 }
        : {
            x: marks.reduce((sum, m) => sum + m.x, 0) / marks.length,
            y: marks.reduce((sum, m) => sum + m.y, 0) / marks.length,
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
      zones: [...layout.zones].flatMap(([id, box]) => {
        const zone = map.zones.find((z) => z.id === id)
        return zone
          ? [
              {
                id,
                x: tenth(box.x),
                y: tenth(box.y),
                width: tenth(box.width),
                height: tenth(box.height),
                revision: zone.revision,
                carry: 'scale' as const,
              },
            ]
          : []
      }),
      plots: [...layout.plots].flatMap(([id, at]) => {
        const plot = map.plots.find((p) => p.id === id)
        return plot ? [{ id, x: tenth(at.x), y: tenth(at.y), revision: plot.revision }] : []
      }),
    }
    const firstZone = payload.zones?.[0]
    const firstPerson = payload.people?.[0]
    const sign = firstZone ?? (firstPerson && { ...firstPerson, id: firstPerson.person_id })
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

  // O5 A: a zone dragged takes along what stands in it: people, plot cards and notes. They move
  // live here; the server moves the same elements, hidden ones too, when the zone is dropped.
  const carrying = useRef<{ id: string; from: Point; moves: Map<string, Point> } | null>(null)
  const onNodeDragStart = (_: unknown, node: MapNode, dragged: MapNode[]) => {
    carrying.current = null
    const zones = dragged.filter((n) => n.type === 'zone')
    if (zones.length === 0) return
    const named = new Set(dragged.map((n) => n.id))
    const dragging = new Set(zones.map((z) => z.id))
    // The zone that carries a point, as the server reads the map (the viewer's zones).
    const homeOf = (anchor: Point) => zoneAt(serverZones, anchor)?.id ?? null
    // A plot card outside every zone follows the zone holding most of its people (then the
    // smaller zone, then the lower id), as the server carries it. For a card Players see, only
    // what Players see counts, whoever drags, so where it lands reveals nothing hidden.
    const plotHome = (plot: ThreadMap['plots'][number], at: Point) => {
      const own = homeOf({ x: at.x + 118, y: at.y + 40 })
      if (own) return own
      const open = !plot.dm_only
      const counted = open ? serverZones.filter((z) => !z.dm_only) : serverZones
      const count = new Map<string, number>()
      for (const id of new Set(plot.people)) {
        const where = positions.get(id)
        const person = people.get(id)
        if (!where || !person || (open && person.dm_only)) continue
        const zone = zoneAt(counted, {
          x: where.x + personWidth / 2,
          y: where.y + monogramSize(person.size) / 2,
        })
        if (zone) count.set(zone.id, (count.get(zone.id) ?? 0) + 1)
      }
      const area = (id: string) => {
        const z = serverZones.find((x) => x.id === id)
        return z ? z.width * z.height : Infinity
      }
      return (
        [...count.keys()].sort(
          (a, b) => count.get(b)! - count.get(a)! || area(a) - area(b) || (a < b ? -1 : 1),
        )[0] ?? null
      )
    }
    const moves = new Map<string, Point>()
    const all = flow.getNodes()
    for (const n of all) {
      if (named.has(n.id)) continue
      const { x, y } = n.position
      // Someone drawn at a computed spot has no place yet: the server does not carry them.
      if (n.type === 'person' && positions.has(n.id)) {
        const zone = homeOf({ x: x + personWidth / 2, y: y + monogramSize(n.data.person.size) / 2 })
        if (zone && dragging.has(zone)) moves.set(n.id, { x, y })
      } else if (n.type === 'plot') {
        const zone = plotHome(n.data.plot, { x, y })
        if (zone && dragging.has(zone)) moves.set(n.id, { x, y })
      }
    }
    for (const n of all) {
      if (named.has(n.id) || n.type !== 'sticky') continue
      const { x, y } = n.position
      const owner = n.data.sticky.person_id
      const placed = owner !== null && positions.has(owner)
      // A note on a placed person goes where the person goes; a loose one by where it stands.
      const follows = placed
        ? named.has(owner) || moves.has(owner)
        : dragging.has(homeOf({ x: x + 80, y: y + 40 }) ?? '')
      if (follows) moves.set(n.id, { x, y })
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
  const onNodeDragStop = (_: unknown, __: MapNode, dragged: MapNode[]) => {
    const held = carrying.current
    carrying.current = null
    if (held && held.moves.size > 0)
      setNodes((list) => list.map((n) => (held.moves.has(n.id) ? { ...n, dragging: false } : n)))
    const zones = dragged.filter((n) => n.type === 'zone')
    const kinds = new Set(dragged.map((n) => n.type))
    // A zone, or a selection that mixes kinds, is one arrangement and one Undo.
    if (zones.length > 0 || kinds.size > 1) {
      const moved = (x: number, y: number, now: Point) => tenth(now.x) !== x || tenth(now.y) !== y
      const payload: ArrangePayload = { people: [], zones: [], plots: [], stickies: [] }
      for (const n of dragged) {
        if (n.type === 'person') {
          const was = positions.get(n.id)
          if (!was || moved(was.x, was.y, n.position))
            payload.people!.push({
              person_id: n.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              revision: was?.revision ?? null,
            })
        } else if (n.type === 'zone') {
          const z = n.data.zone
          if (moved(z.x, z.y, n.position))
            payload.zones!.push({
              id: z.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              width: z.width,
              height: z.height,
              revision: z.revision,
              carry: 'shift',
            })
        } else if (n.type === 'plot') {
          const p = n.data.plot
          if (moved(p.x, p.y, n.position))
            payload.plots!.push({
              id: p.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              revision: p.revision,
            })
        } else if (n.type === 'sticky') {
          const sticky = n.data.sticky
          if (moved(sticky.x, sticky.y, n.position))
            payload.stickies!.push({
              id: sticky.id,
              x: tenth(n.position.x),
              y: tenth(n.position.y),
              revision: sticky.revision,
            })
        }
      }
      const count = Object.values(payload).reduce((sum, list) => sum + list.length, 0)
      if (count === 0) return
      const only = payload.zones!.length === 1 && count === 1
      void actions
        .arrange(only ? t('threads.label.zone') : t('threads.label.moveMany'), payload)
        .catch((error) => {
          // Nothing was written: the nodes go back to where the map says they are.
          setNodes(sync)
          failed(error)
        })
      return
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
    // Far away a zone is a place to go into, not to edit.
    if (farView && node.type === 'zone') return void goToZone(node.data.zone)
    if (picking) {
      if ((node.type === 'person' || node.type === 'faction') && node.id !== picking)
        void createThread(picking, node.id)
      setPicking(null)
      return
    }
    if (node.type === 'person' || node.type === 'sticky' || node.type === 'plot')
      open({ kind: node.type, id: node.id })
    else if (node.type === 'faction') open({ kind: 'person', id: node.id })
    else if (node.type === 'zone') open({ kind: 'zone', id: node.id })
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
      void undoRedo(event.shiftKey ? 'redo' : 'undo')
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
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith('Arrow')) return
    const moved = flow.getNodes().filter((n) => n.selected)
    if (moved.length > 0) onNodeDragStop(null, moved[0]!, moved)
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
    enterZone: (zone) => void goToZone(zone),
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
    resizeZone,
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
      <div ref={board} className="thr-board" data-view={mode} onKeyDown={closeOnEscape}>
        <ConvertNotice
          conversion={conversion}
          campaignId={campaign.id}
          onReview={() => setConverting(true)}
        />
        <Toolbar
          episode={episode}
          latest={latest}
          onEpisode={onEpisode}
          viewMode={mode}
          onViewMode={(next) => {
            setViewMode(next)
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
            if (what === 'person') setNaming('')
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
                  zones={map.zones}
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
                    nodeColor={(node) =>
                      node.type === 'zone' || node.type === 'frame'
                        ? 'transparent'
                        : 'var(--thr-ink)'
                    }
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
          initial={naming}
          episode={episode}
          preset={null}
          onClose={() => setNaming(null)}
          onCreated={(id, name) => {
            setNaming(null)
            // H1 A: the new person waits in the middle of the view, with their card open.
            const at = freeSpotNear(viewCentre(), takenSpots())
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
  onAdd: (what: 'person' | 'thread' | 'sticky' | 'zone' | 'plot') => void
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
          leftSection={<SquareDashed size={16} aria-hidden="true" />}
          onClick={() => onAdd('zone')}
        >
          {t('threads.add.zone')}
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
    requestAnimationFrame(() => {
      if (!open.current || !focusLost()) return
      row.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    })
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
}: {
  radial: Radial
  person: Person | null
  onClose: () => void
  onEdit: (id: string) => void
  onPicture: (id: string) => void
  onThread: (id: string) => void
  onFocus: (id: string) => void
  onCreate: (what: 'sticky' | 'zone' | 'plot', personId: string | null) => void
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
          key: 'zone',
          icon: SquareDashed,
          label: t('threads.add.zone'),
          run: () => onCreate('zone', null),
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
