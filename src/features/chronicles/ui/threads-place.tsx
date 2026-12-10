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
  type Connection,
  type Edge,
  type NodeMouseHandler,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import {
  Check,
  Crosshair,
  Ellipsis,
  Eye,
  EyeOff,
  Layers as LayersIcon,
  Maximize,
  Minus,
  NotebookPen,
  Pencil,
  Plus,
  Redo2,
  Search,
  LayoutGrid,
  Spline,
  SquareDashed,
  StickyNote,
  Undo2,
  UserPlus,
  Users,
  Image as ImageIcon,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone, useWide } from '@/shared/ui/use-viewport'
import { useChronicleAccess, useChronicles } from '../api'
import type { Chronicle, Person } from '../domain/chronicle'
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
  palette,
  personMatches,
  playerMap,
  plotZone,
  plotsAt,
  tenth,
  threadMoment,
  zoneAt,
  zoneBundles,
  type ArrangePayload,
  type Point,
  type Thread,
  type ThreadMap,
} from '../domain/threads'
import '@fontsource-variable/literata/wght.css'
import { useThreadMap, useThreadWrites } from '../threads-api'
import { useUndoNotice } from './feedback'
import { ZoneRing } from './zone-ring'
import { EpisodeStepper } from './episode-stepper'
import { useMapActions, type MapActions } from './map-actions'
import { Monogram } from './monogram'
import { NewPerson } from './new-person'
import { PersonCard } from './person-card'
import {
  MapContext,
  allLayers,
  useMapView,
  monogramSize,
  type Layers,
  type MapView,
  type PanelKind,
  type PanelTarget,
} from './thread-context'
import { ThreadList } from './thread-list'
import { LineSample } from './thread-look'
import type { Box, BundleEdge, MapNode, ThreadEdge, LinkEdge } from './thread-nodes'
import { ConnectDialog, NewElementEditor, PanelFor, PersonLead } from './thread-panels'
import { PlotList } from './thread-plots'
import { PeekSheet } from './peek-sheet'
import { edgeTypes, nodeTypes } from './thread-types'
import { useMapSaveFailed } from './thread-words'
import './threads.css'

/** A person node's width on the map, in map units; the mark sits centred at its top. */
const personWidth = 132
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
// Fitting leaves room for what floats over the map: the toolbar on wide screens, the banner on others.
const fitPadding = (wide: boolean) =>
  wide
    ? ({ top: '96px', right: '48px', bottom: '48px', left: '80px' } as const)
    : ({ top: '72px', right: '32px', bottom: '72px', left: '32px' } as const)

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
  const phone = usePhone()
  const wide = useWide()
  const scheme = useComputedColorScheme('dark')
  const flow = useReactFlow<MapNode, Edges>()
  const { userId } = useChronicleAccess()
  const writes = useThreadWrites()
  const actions = useMapActions(writes)
  const failed = useMapSaveFailed()
  const undoNotice = useUndoNotice()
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
  // M11: the one node of the map in the tab order; arrows move it to the next one.
  const [roving, setRoving] = useState<string | null>(null)
  const [findAt, setFindAt] = useState(-1)
  const frame = useRef<HTMLDivElement>(null)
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
    (patch: Record<string, string | null>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [key, value] of Object.entries(patch))
            if (value) next.set(key, value)
            else next.delete(key)
          return next
        },
        { replace: true },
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
      setParam('open', next ? `${next.kind}:${next.id}` : null)
    },
    [setParam],
  )
  // B2, B3: "Their threads" sets the focus and closes the panel in one change of the URL.
  const focusOn = useCallback(
    (id: string | null) => patchParams({ focus: id, open: null }),
    [patchParams],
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
  const focused = focus ? people.get(focus) : undefined
  const shownIds = useMemo(() => {
    if (!focus) return presentIds
    const ids = new Set([focus])
    for (const thread of drawn)
      if (thread.from_person === focus || thread.to_person === focus) {
        ids.add(thread.from_person)
        ids.add(thread.to_person)
      }
    return ids
  }, [drawn, focus, presentIds])
  const threadsShown = useMemo(
    () =>
      drawn.filter(
        (thread) =>
          shownIds.has(thread.from_person) &&
          shownIds.has(thread.to_person) &&
          (!focus || thread.from_person === focus || thread.to_person === focus),
      ),
    [drawn, focus, shownIds],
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
    const waiting = present.filter((p) => linked.has(p.id) && !result.has(p.id) && !off.has(p.id))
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
  }, [map.positions, map.threads, map.zones, off, present])
  const unplaced = present.filter((p) => !spots.has(p.id))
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
  const plots = useMemo(() => plotsAt(map.plots, episode), [episode, map.plots])
  const openPlots = plots.filter(
    (plot) => plot.closed_episode === null || plot.closed_episode > episode,
  )
  const zoneCounts = useMemo(() => {
    const counts = new Map<string, { people: number; plots: number }>()
    const at = (id: string) => {
      const count = counts.get(id) ?? { people: 0, plots: 0 }
      counts.set(id, count)
      return count
    }
    for (const person of present) {
      const zone = zoneOf(person.id)
      if (zone) at(zone).people++
    }
    for (const plot of openPlots) {
      const zone = plotZone(plot, zoneOf, map.zones)
      if (zone) at(zone).plots++
    }
    return counts
  }, [map.zones, openPlots, present, zoneOf])

  // H1 D: what a selection is about. The open person, thread or plot, the focused person, or the
  // people the search finds, with their threads; the rest of the map fades.
  const openPlot =
    target?.kind === 'plot' ? (map.plots.find((plot) => plot.id === target.id) ?? null) : null
  const highlight = useMemo(() => {
    const ids = new Set<string>()
    const threads = new Set<string>()
    const around = (id: string) => {
      ids.add(id)
      for (const thread of threadsShown)
        if (thread.from_person === id || thread.to_person === id) {
          threads.add(thread.id)
          ids.add(thread.from_person)
          ids.add(thread.to_person)
        }
    }
    if (target?.kind === 'person') around(target.id)
    else if (target?.kind === 'thread') {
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
    if (ids.size === 0 && focus) around(focus)
    if (ids.size === 0 && matches) for (const id of matches) around(id)
    return ids.size > 0 || (matches !== null && matches.size === 0)
      ? { people: ids, threads }
      : null
  }, [focus, map.stickies, map.threads, matches, openPlot, target, threadsShown])
  const ringed = useMemo(() => new Set(openPlot?.people ?? []), [openPlot])
  const farView = far && layers.zones && map.zones.length > 0 && !focus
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
      if (!at || person.archived || (person.dm_only && !map.dm)) continue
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
  const ringBundles = useMemo(
    () => (ringView ? zoneBundles(threadsShown, zoneOf) : []),
    [ringView, threadsShown, zoneOf],
  )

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
  const built = useMemo(() => {
    const nodes: MapNode[] = []
    const edges: Edges[] = []
    if (layers.zones && !focus)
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
    for (const person of present) {
      const at = spots.get(person.id)
      if (!at || !shownIds.has(person.id)) continue
      nodes.push({
        id: person.id,
        type: 'person',
        position: { x: at.x, y: at.y },
        data: { person },
        width: personWidth,
        ariaLabel: person.name,
        // Far away a zone's card stands for its people; whoever is in no zone stays in sight.
        hidden: farView && zoneOf(person.id) !== null,
      })
    }
    const placedIds = new Set(nodes.filter((n) => n.type === 'person').map((n) => n.id))
    const shownThreads = new Set(threadsShown.map((x) => x.id))
    if (layers.notes)
      for (const sticky of map.stickies) {
        if (sticky.person_id && !placedIds.has(sticky.person_id)) continue
        if (sticky.thread_id && !shownThreads.has(sticky.thread_id)) continue
        if (focus && !sticky.person_id && !sticky.thread_id) continue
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
    // (the party's companions) stays out of the way until one of them is focused or open.
    const opened =
      target?.kind === 'person' ? target.id : target?.kind === 'thread' ? target.id : null
    const quiet = (thread: Thread) => {
      if (!layers.zones || focus || thread.motive.trim()) return false
      if (opened && [thread.id, thread.from_person, thread.to_person].includes(opened)) return false
      if (highlight?.threads.has(thread.id)) return false
      const zone = zoneOf(thread.from_person)
      return zone !== null && zone === zoneOf(thread.to_person)
    }
    const threadsDrawn = threadsShown.filter((thread) => !quiet(thread))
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
          thread,
          lane: flip === 1 ? index : lane.length - 1 - index,
          lanes: lane.length,
        },
        focusable: false,
        hidden: farView,
      })
    }
    // H1 D: far away, one line between two zones for all the threads that cross between them.
    if (farView)
      for (const pair of zoneBundles(threadsShown, zoneOf))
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
    farView,
    focus,
    highlight,
    layers,
    map.stickies,
    map.zones,
    openPlot,
    present,
    shownIds,
    spots,
    t,
    target,
    partyZone,
    threadsShown,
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

  // H1: the map fills the screen below the page header, whatever the header holds.
  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const measure = () => {
      const top = node.getBoundingClientRect().top + window.scrollY
      node.style.setProperty('--thr-top', `${Math.round(top)}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [viewMode])

  // A zone shown up close: fitted, or its top left (where its name is) at a readable size.
  const showZone = useCallback(
    async (zone: ThreadMap['zones'][number], duration: number) => {
      const legible = 0.45
      const { x, y, width, height } = zone
      await flow.fitBounds({ x, y, width, height }, { padding: fitPadding(wide), duration })
      if (flow.getZoom() >= legible) return
      const room = frame.current?.getBoundingClientRect()
      const across = room?.width ?? 360
      const down = room?.height ?? 480
      const cx = width * legible > across ? x + (across / 2 - 16) / legible : x + width / 2
      const cy = height * legible > down ? y + (down / 2 - 40) / legible : y + height / 2
      await flow.setCenter(cx, cy, { zoom: legible, duration })
    },
    [flow, wide],
  )

  // R2 A: the map opens and fits whole, its plot threads folded into seals when far. The phone
  // opens on the party's zone (R6 A), or on its focused person when that view is too small.
  const fit = useCallback(
    async (opening = false) => {
      const legible = 0.45
      const duration = phone ? 0 : glide(250)
      if (phone && opening && !focus && partyZone && layers.zones)
        return void showZone(partyZone, duration)
      // The people and the zones frame the view, not a far-off note; never so far out that the
      // map stops reading.
      const framed = flow
        .getNodes()
        .filter((n) => n.type === 'person' || n.type === 'zone')
        .map((n) => ({ id: n.id }))
      // H1 D: far away the zones read as cards, so a whole map with zones stays whole.
      const cards = layers.zones && map.zones.length > 0 && !focus
      await flow.fitView({
        padding: fitPadding(wide),
        duration,
        minZoom: cards ? cardsMinZoom : fitMinZoom,
        maxZoom: 1.2,
        includeHiddenNodes: true,
        nodes: framed.length > 0 ? framed : undefined,
      })
      const zoom = flow.getZoom()
      if (!phone || zoom >= legible || (cards && zoom < farIn)) return
      // A phone too far to read people but not far enough for the zone cards: the ring, then.
      if (cards) {
        const whole = flow.getNodesBounds(flow.getNodes().filter((n) => !n.hidden))
        return void flow.setCenter(whole.x + whole.width / 2, whole.y + whole.height / 2, {
          zoom: farIn - 0.02,
        })
      }
      // A phone that opens too far to read centres on its person, or on the middle of the map.
      const at = focus ? spots.get(focus) : undefined
      if (at && focused)
        return void flow.setCenter(at.x + personWidth / 2, at.y + monogramSize(focused.size) / 2, {
          zoom: legible,
        })
      if (!opening) return
      const bounds = flow.getNodesBounds(flow.getNodes())
      void flow.setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, {
        zoom: legible,
      })
    },
    [flow, focus, focused, layers.zones, map.zones.length, partyZone, phone, showZone, spots, wide],
  )

  // The view fits who is shown when the map opens, when the focus changes and once the first
  // people are placed.
  const fitted = useRef<string | null>(null)
  const opening = useRef(target !== null)
  const placed = spots.size > 0
  useEffect(() => {
    const key = `${focus ?? 'all'}:${placed}`
    if (fitted.current === key || nodes.length === 0) return
    fitted.current = key
    // A link that opens something frames that instead (below).
    if (opening.current) return
    requestAnimationFrame(() => requestAnimationFrame(() => void fit(true)))
  }, [fit, focus, nodes.length, placed])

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
  const reveal = useCallback(
    (rect: { x: number; y: number; width: number; height: number }) => {
      const box = frame.current?.getBoundingClientRect()
      if (!box) return
      const panelWidth = Math.min(420, box.width * 0.48) + 24
      const columnWidth = plotsOpen && !phone ? Math.min(300, box.width * 0.4) + 24 : 0
      const sheetTop = phone ? window.innerHeight * 0.58 - box.top : box.height
      const area = {
        left: columnWidth + 16,
        top: wide ? 96 : 16,
        right: box.width - (phone ? 0 : panelWidth) - 16,
        bottom: Math.min(box.height, sheetTop) - 16,
      }
      const across = area.right - area.left
      const down = area.bottom - area.top
      if (across < 80 || down < 80) return
      const view = flow.getViewport()
      const seen =
        view.zoom >= farOut &&
        view.x + rect.x * view.zoom >= area.left &&
        view.x + (rect.x + rect.width) * view.zoom <= area.right &&
        view.y + rect.y * view.zoom >= area.top &&
        view.y + (rect.y + rect.height) * view.zoom <= area.bottom
      if (seen) return
      const fits = Math.min(across / (rect.width + 120), down / (rect.height + 120))
      const zoom = Math.max(farOut + 0.08, Math.min(fits, Math.max(view.zoom, 0.7), 1.1))
      void flow.setViewport(
        {
          x: area.left + across / 2 - (rect.x + rect.width / 2) * zoom,
          y: area.top + down / 2 - (rect.y + rect.height / 2) * zoom,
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
      return at && person
        ? { x: at.x, y: at.y, width: personWidth, height: monogramSize(person.size) + 40 }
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
    let rect: { x: number; y: number; width: number; height: number } | null = null
    if (target.kind === 'person') rect = spot(target.id)
    else if (target.kind === 'thread') {
      const thread = map.threads.find((x) => x.id === target.id)
      if (thread) rect = around([spot(thread.from_person), spot(thread.to_person)])
    } else if (target.kind === 'zone') rect = map.zones.find((x) => x.id === target.id) ?? null
    else if (target.kind === 'plot') {
      const plot = map.plots.find((x) => x.id === target.id)
      if (plot)
        rect = around([
          ...plot.people.map(spot),
          plot.people.some((id) => spots.has(id))
            ? null
            : { x: plot.x, y: plot.y, width: 236, height: 120 },
        ])
    } else if (target.kind === 'sticky') {
      const sticky = map.stickies.find((x) => x.id === target.id)
      if (sticky) rect = { x: sticky.x, y: sticky.y, width: 168, height: 120 }
    }
    // Tried again once the map knows where everyone stands.
    if (!rect) return
    shown.current = key
    opening.current = false
    requestAnimationFrame(() => requestAnimationFrame(() => reveal(rect)))
  }, [map, people, reveal, spots, target])

  const viewCentre = () => {
    const box = frame.current?.getBoundingClientRect()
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
  const settle = (shown: () => boolean) => {
    const start = performance.now()
    const look = () => {
      if (shown() || performance.now() - start > 600) void fit()
      else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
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
    try {
      const done = await actions.arrange(t('threads.rearrange'), payload)
      const undo = done.undo
      // Already in order: nothing moved, so there is nothing to undo.
      if (!undo) return
      settle(() => {
        const node = sign && flow.getNode(sign.id)
        return !!node && node.position.x === sign.x && node.position.y === sign.y
      })
      undoNotice(
        t(centre && centre.id === partyZone?.id ? 'threads.rearranged' : 'threads.rearrangedPlain'),
        async () => {
          const before = bounds()
          await undo().then(() => settle(() => bounds() !== before), failed)
        },
        true,
      )
    } catch (error) {
      failed(error)
    }
  }
  const undoRedo = async (which: 'undo' | 'redo') => {
    const whole =
      (which === 'undo' ? actions.undoLabel : actions.redoLabel) === t('threads.rearrange')
    const before = bounds()
    try {
      const label = await actions[which]()
      if (label && whole) settle(() => bounds() !== before)
      if (label)
        notificationsShow(
          which === 'undo' ? t('threads.undone', { label }) : t('threads.redone', { label }),
        )
    } catch (error) {
      failed(error)
    }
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
    if (farView && node.type === 'zone') return void showZone(node.data.zone, glide(300))
    if (picking) {
      if (node.type === 'person' && node.id !== picking) void createThread(picking, node.id)
      setPicking(null)
      return
    }
    if (node.type === 'person' || node.type === 'sticky' || node.type === 'plot')
      open({ kind: node.type, id: node.id })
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
    if (event.key !== 'Escape' || !target || phone || event.defaultPrevented) return
    const from = event.target as HTMLElement
    if (from.closest('[aria-expanded="true"], [role="dialog"], [role="menu"]')) return
    open(null)
  }

  // The side panel takes the focus when it opens and gives it back to what opened it on close.
  const opener = useRef<HTMLElement | null>(null)
  const openKey = draft ? `draft:${draft.what}` : target ? `${target.kind}:${target.id}` : null
  useEffect(() => {
    if (phone) return
    const active = document.activeElement
    if (openKey) {
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !side.current?.contains(active)
      )
        opener.current = active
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
        else frame.current?.querySelector<HTMLElement>('.react-flow__node')?.focus()
      })
    }
  }, [openKey, phone])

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
    const centre = (node: MapNode) => ({
      x: node.position.x + (node.measured?.width ?? node.width ?? 0) / 2,
      y: node.position.y + (node.measured?.height ?? node.height ?? 0) / 2,
    })
    const from = centre(here)
    let best: { id: string; score: number } | null = null
    for (const node of flow.getNodes()) {
      if (node.id === here.id || !walkable(node)) continue
      const to = centre(node)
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
    enterZone: (zone) => void showZone(zone, glide(300)),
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
  const pickPlot = (plot: { id: string }) => {
    // The list steps aside where it and the panel would leave no map between them.
    if (phone || (frame.current?.clientWidth ?? 0) < 1100) setPlotsOpen(false)
    open({ kind: 'plot', id: plot.id })
  }
  // m2: Picture on the radial menu opens the person with their portrait choices.
  const openPortrait = (id: string) => {
    open({ kind: 'person', id })
    let tries = 0
    const look = () => {
      const button = document.querySelector<HTMLElement>(
        '.thr-panel .chr-portrait-button, .thr-sheet .chr-portrait-button',
      )
      if (button) button.click()
      else if (tries++ < 30) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  const found = matches
    ? present
        .filter((p) => matches.has(p.id) && spots.has(p.id))
        .sort((a, b) => a.name.localeCompare(b.name))
    : []

  return (
    <MapContext.Provider value={view}>
      <div ref={board} className="thr-board" data-view={viewMode} onKeyDown={closeOnEscape}>
        <Toolbar
          episode={episode}
          latest={latest}
          onEpisode={onEpisode}
          viewMode={viewMode}
          onViewMode={setViewMode}
          search={search}
          onSearch={(value) => {
            setSearch(value)
            setFindAt(-1)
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
            const at = spots.get(person.id)!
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
        />
        {viewMode === 'list' ? (
          <div className="thr-list-layout" data-detail={panel && !phone ? true : undefined}>
            <ThreadList
              people={present}
              plots={plots}
              search={search}
              zoneOf={zoneOf}
              onConnect={setConnectFrom}
            />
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
            <div className="thr-canvas">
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
                onPlots={() => setPlotsOpen((o) => !o)}
                offMap={phone && !focus ? unplaced.length : 0}
                onOffMap={() => setOffMapOpen(true)}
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
                  <PlotList plots={plots} active={openPlot?.id ?? null} onPick={pickPlot} />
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
                  edge.type === 'thread' && open({ kind: 'thread', id: edge.id })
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
                minZoom={0.15}
                maxZoom={2.2}
                zoomOnDoubleClick={false}
                deleteKeyCode={null}
                nodesFocusable
                nodesDraggable={!arranging}
                edgesFocusable={false}
                onlyRenderVisibleElements
                proOptions={{ hideAttribution: true }}
                aria-label={t('threads.mapLabel')}
                onMove={(_, viewport) => scaleText(viewport.zoom)}
                onInit={(instance) => scaleText(instance.getZoom())}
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
              {ringView && (
                <ZoneRing
                  zones={map.zones}
                  party={partyZone?.id ?? null}
                  counts={zoneCounts}
                  bundles={ringBundles}
                  origin={(zone) => {
                    const box = frame.current?.getBoundingClientRect()
                    if (!box) return null
                    const at = flow.flowToScreenPosition({
                      x: zone.x + zone.width / 2,
                      y: zone.y + zone.height / 2,
                    })
                    return { x: at.x - box.left, y: at.y - box.top }
                  }}
                  onPick={(zone) => void showZone(zone, glide(300))}
                  onKeyDown={onKeyDown}
                />
              )}
              {focused && !picking && (
                <div className="thr-banner" role="status">
                  <span className="user-copy">{t('threads.focusing', { name: focused.name })}</span>
                  <Button variant="default" size="compact-md" onClick={() => focusOn(null)}>
                    {t('threads.focusAll')}
                  </Button>
                </div>
              )}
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
                  {/* Anyone, also people the focused view does not show. */}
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
            {!focus && !phone && unplaced.length > 0 && (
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
          >
            {panel}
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
            <PlotList plots={plots} active={openPlot?.id ?? null} onPick={pickPlot} />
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

/** A short map notice, at the foot of the screen like the map's undo notice. */
function notificationsShow(message: string) {
  void import('@mantine/notifications').then(({ notifications }) =>
    notifications.show({ message, autoClose: 3000, position: 'bottom-center' }),
  )
}

/** H1: the floating toolbar: the moment, search, map or list, layers, undo, rearrange, add. */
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
}: {
  phone: boolean
  episode: number
  latest: number
  onEpisode: (episode: number) => void
  viewMode: 'map' | 'list'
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
  onUndoRedo: (which: 'undo' | 'redo') => Promise<void>
  onRearrange: () => Promise<void>
  /** A write is in flight: Rearrange waits, so no revision goes stale. */
  arranging: boolean
  onAdd: (what: 'person' | 'thread' | 'sticky' | 'zone' | 'plot') => void
}) {
  const { t } = useTranslation()
  const [searching, setSearching] = useState(false)
  const [canHover] = useState(hovers)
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
      </Menu.Dropdown>
    </Menu>
  )
  const viewSwitch = (
    <SegmentedControl
      aria-label={t('threads.view.label')}
      value={viewMode}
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
      rightSectionWidth={found > 0 ? 72 : undefined}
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
        <MoreTools
          viewSwitch={viewSwitch}
          layerChecks={layerChecks}
          undo={undo}
          redo={redo}
          actions={actions}
          onUndoRedo={onUndoRedo}
          onRearrange={onRearrange}
          arranging={arranging}
        />
        {addMenu}
      </div>
    )
  return (
    <div className="thr-toolbar" role="toolbar" aria-label={t('threads.toolbar')}>
      <EpisodeStepper episode={episode} latest={latest} onChange={onEpisode} />
      {searchField}
      {viewSwitch}
      <div className="thr-tools">
        <Popover position="bottom-end" withinPortal>
          <Popover.Target>
            <Tooltip label={t('threads.layers')} disabled={!canHover}>
              <ActionIcon variant="default" size={44} aria-label={t('threads.layers')}>
                <LayersIcon size={20} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Popover.Target>
          <Popover.Dropdown>{layerChecks}</Popover.Dropdown>
        </Popover>
        <Tooltip label={undo} disabled={!canHover}>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={undo}
            disabled={!actions.undoLabel}
            onClick={() => void onUndoRedo('undo')}
          >
            <Undo2 size={20} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={redo} disabled={!canHover}>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={redo}
            disabled={!actions.redoLabel}
            onClick={() => void onUndoRedo('redo')}
          >
            <Redo2 size={20} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Button
          variant="default"
          leftSection={<LayoutGrid size={16} aria-hidden="true" />}
          // Not disabled: a focused button keeps its focus while the map is written.
          data-disabled={arranging || undefined}
          aria-disabled={arranging || undefined}
          onClick={() => void onRearrange()}
        >
          {t('threads.rearrange')}
        </Button>
        {addMenu}
      </div>
    </div>
  )
}

/** R5 A: the phone's other map tools in one sheet: view, layers, undo and rearrange. */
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
  viewSwitch: ReactNode
  layerChecks: ReactNode
  undo: string
  redo: string
  actions: MapActions
  onUndoRedo: (which: 'undo' | 'redo') => Promise<void>
  onRearrange: () => Promise<void>
  arranging: boolean
}) {
  const { t } = useTranslation()
  const [opened, setOpened] = useState(false)
  const rearrange = () => {
    if (arranging) return
    setOpened(false)
    void onRearrange()
  }
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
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
          onClick={() => setOpened((o) => !o)}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown aria-label={t('threads.more')} role="dialog">
        <Stack gap="md" className="thr-more">
          {viewSwitch}
          <section className="thr-more-part" aria-labelledby="thr-more-layers">
            <Text id="thr-more-layers" className="thr-more-title">
              {t('threads.layers')}
            </Text>
            {layerChecks}
          </section>
          <div className="thr-more-row">
            <Button
              variant="default"
              px="sm"
              leftSection={<Undo2 size={16} aria-hidden="true" />}
              aria-label={undo}
              disabled={!actions.undoLabel}
              onClick={() => void onUndoRedo('undo')}
            >
              {t('threads.undo')}
            </Button>
            <Button
              variant="default"
              px="sm"
              leftSection={<Redo2 size={16} aria-hidden="true" />}
              aria-label={redo}
              disabled={!actions.redoLabel}
              onClick={() => void onUndoRedo('redo')}
            >
              {t('threads.redo')}
            </Button>
          </div>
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
  onPlots,
  offMap,
  onOffMap,
}: {
  open: boolean
  onToggle: () => void
  actions: MapActions
  onFit: () => void
  hidden: Set<string>
  onHidden: (hidden: Set<string>) => void
  plots: number
  plotsOpen: boolean
  onPlots: () => void
  offMap: number
  onOffMap: () => void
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
          <button
            type="button"
            id="thr-legend-title"
            className="thr-legend-toggle"
            aria-expanded={open}
            aria-controls="thr-legend-list"
            onClick={onToggle}
          >
            <Spline size={16} aria-hidden="true" />
            {hidden.size > 0
              ? t('threads.legendHidden', { count: hidden.size })
              : t('threads.legend')}
          </button>
          {open && (
            <div id="thr-legend-list">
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
          <button
            type="button"
            className="thr-dock-button"
            aria-expanded={plotsOpen}
            onClick={onPlots}
          >
            <NotebookPen size={16} aria-hidden="true" />
            {t('threads.plots.toggle', { count: plots })}
          </button>
          {offMap > 0 && (
            <button type="button" className="thr-dock-button" onClick={onOffMap}>
              <Users size={16} aria-hidden="true" />
              {t('threads.offMap', { count: offMap })}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** H4 B: people not on the map wait at its foot; a tap places them, a drag drops them. */
function FootRow({ people, onPlace }: { people: Person[]; onPlace: (person: Person) => void }) {
  const { t } = useTranslation()
  return (
    <section className="thr-row" aria-labelledby="thr-row-title">
      <h2 id="thr-row-title" className="thr-row-title">
        {t('threads.row')}
      </h2>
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
              >
                <Monogram person={person} />
                <span className="user-copy">{person.name}</span>
              </button>
            </li>
          ))}
      </ul>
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
