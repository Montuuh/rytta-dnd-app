import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Button, Menu } from '@mantine/core'
import { NoteSlot } from '@/shared/ui/note-slot'
import { Drawer } from '@/shared/ui/overlays'
import { useMediaQuery } from '@mantine/hooks'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import {
  ArrowLeft,
  Armchair,
  BookOpenText,
  BoxSelect,
  Monitor,
  Music,
  RotateCcw,
  RotateCw,
  Settings2,
  Shuffle,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/features/auth'
import { CheatSheetTrigger } from '@/features/cheat-sheet'
import {
  combatStateQuery,
  encounterPlanQuery,
  encountersQuery,
  isLive,
  MapAmount,
  MapCombatantDetail,
  MapCombatCard,
  MapOrder,
  MapTurnBar,
  RunnerError,
  undoableHits,
  useCombatRealtime,
  useRunner,
  useSaveEncounterPlan,
  type Combatant,
  type MapHit,
  type Run,
} from '@/features/combat'
import { ShowError } from '@/features/showing'
import { useShow } from '@/shared/ui/show-context'
import { useAside, usePageAtLeast } from '@/shared/ui/use-page-at-least'
import { usePhone } from '@/shared/ui/use-viewport'
import { libraryQuery, tabletopQuery, useTabletopAction, useTabletopRealtime } from '../api'
import { TableAudio } from '../audio/engine'
import { fromSetup, squaresThatFit } from '../domain/calibration'
import {
  angleTo,
  areaCells,
  areaRevealed,
  caughtTokens,
  cellCenter,
  clamp,
  doorSquares,
  measurePath,
  nearestEdge,
  placeFrame,
  propFootprint,
  roomAt,
  type AreaPlacement,
  snapItem,
  type Point,
} from '../domain/geometry'
import {
  roomNumbers,
  type Card,
  type DoorState,
  type Item,
  type ItemPatch,
  type Scene,
  type TabletopView,
} from '../domain/model'
import type { TabletopAction } from '../data/repository'
import { propById } from '../domain/props'
import { AreaDrawing, Board } from './board'
import { combatantOf } from './combatant-of'
import { CaughtList, Inspector } from './inspector'
import { PropIcon } from './prop-art'
import { decodePictures, pictureCount, pictureUrls, variantOf } from './sprites'
import { preparedView, saveBoardView, savedBoardView, savePreparedView } from './prepared-view'
import { TableProjectionButton } from './projection'
import { useRouteText } from './distance'
import { AreaOptions, FogOptions, MeasureReadout, OptionStrip, ToolKit } from './kit'
import { MeasureTape, PingRipple, TableFrame } from './overlays'
import { AudioPanel, PropsPanel, ScenePanel, StoryPanel, TokensPanel } from './panels'
import { paintedScene, U } from './palette'
import {
  defaultArea,
  defaultFog,
  toolKeys,
  tools,
  type AreaSettings,
  type FogSettings,
  type Tool,
} from './tools'
import { ItemMenu, type MenuAt } from './item-menu'
import { MapCorner, MapMode, TableMenu, type Mode } from './map-controls'
import { useMapUndo } from './use-map-undo'
import { fitRegion, tokensRegion } from '../domain/phone-map'
import { useBoardView, type Insets } from './viewport'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { tabRow } from '@/shared/ui/tab-row'
import { entrancePoint, isFloor, placeTokens, standsOnFloor } from '../domain/placement'
import { startOnTable } from '../domain/start'
import { undoOf, wholeItem, withIds } from '../domain/undo'

/** The words for a failed write (see tabletopErrorCode). */
const failureKey = (code: string) =>
  code === 'full'
    ? 'tabletop.error.full'
    : code === 'storageQuota'
      ? 'common.storageQuota'
      : code === 'sceneLimit'
        ? 'tabletop.error.sceneLimit'
        : code === 'fogFull'
          ? 'tabletop.error.fogFull'
          : code === 'offline'
            ? 'tabletop.error.offline'
            : code === 'stale'
              ? 'tabletop.error.stale'
              : 'tabletop.error.save'

/** Failures worth trying again as they were (a stale or full scene needs a different change). */
const retryable = (code: string) => code === 'offline' || code === 'unavailable'

type Panel = 'tokens' | 'props' | 'story' | 'audio' | 'scene'
const panels: { key: Panel; icon: typeof Users }[] = [
  { key: 'tokens', icon: Users },
  { key: 'props', icon: Armchair },
  { key: 'story', icon: BookOpenText },
  { key: 'audio', icon: Music },
  { key: 'scene', icon: Settings2 },
]

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    Boolean(target.closest('[role="listbox"],[role="menu"]')))

/** The width of a creature's card beside its token (tabletop.css says the same). */
const cardWidth = 332

/** The DM's own choice to keep the party in the middle of the table, for this device. */
const followKey = 'rytta.tabletop.follow'
const readFollow = () => {
  try {
    return localStorage.getItem(followKey) === 'on'
  } catch {
    return false
  }
}

/** The fights whose creatures may stand on this map: the live one and the ones being prepared. */
function useMapFights(campaignId: string, items: readonly Item[]) {
  const { state } = useAuth()
  const userId = state.user!.id
  const current = useQuery(combatStateQuery(userId, campaignId, null, false))
  const list = useQuery(encountersQuery(userId, campaignId))
  const known = new Set((current.data?.combatants ?? []).map((c) => c.id))
  const missing = items.some((i) => i.combatant_id && !known.has(i.combatant_id))
  const drafts = (list.data ?? []).filter((e) => e.status === 'draft').slice(0, 12)
  // A prepared fight changes only when the DM changes it: read once, and again when a write says so.
  const prepared = useQueries({
    queries: drafts.map((draft) => ({
      ...combatStateQuery(userId, campaignId, draft.id, false),
      refetchInterval: false as const,
      enabled: missing,
    })),
  })
  const stamp = [current.dataUpdatedAt, ...prepared.map((q) => q.dataUpdatedAt)].join()
  return useMemo(() => {
    const states = prepared.flatMap((q) => (q.data?.encounter ? [q.data] : []))
    const live = current.data?.encounter ? current.data : null
    const all = live ? [live, ...states] : states
    const byId = new Map<string, Combatant>()
    for (const fight of [...all].reverse()) for (const c of fight.combatants) byId.set(c.id, c)
    // A character placed before the fight wears its turn and its health too.
    if (live && isLive(live.encounter?.status))
      for (const c of live.combatants)
        if (c.character_id) byId.set(`character:${c.character_id}`, c)
    return { all, live, byId }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp])
}

/**
 * A phone on its side, or a page enlarged to twice its size: the map keeps the height and everything else goes to
 * the edges. A keyboard that takes the height while something is written does not count.
 */
const flatQuery = '(max-height: 30em)'
function useFlat() {
  const [flat, setFlat] = useState(() => window.matchMedia(flatQuery).matches)
  useEffect(() => {
    const media = window.matchMedia(flatQuery)
    const read = () => {
      const writing = document.activeElement?.matches('input, textarea, [contenteditable="true"]')
      if (!writing) setFlat(media.matches)
    }
    media.addEventListener('change', read)
    document.addEventListener('focusout', read)
    return () => {
      media.removeEventListener('change', read)
      document.removeEventListener('focusout', read)
    }
  }, [])
  return flat
}

export function TabletopEditor({ campaignId, sceneId }: { campaignId: string; sceneId: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const navigate = useNavigate()
  // Beside the DM's cheat sheet a portrait tablet leaves a phone's width: the map is laid out as one.
  const phoneWide = usePhone()
  const roomy = usePageAtLeast(40)
  const flat = useFlat()
  const phone = phoneWide || !roomy || flat
  const connected = useTabletopRealtime(campaignId, true)
  // The board is the page: the app's header and bottom bar make way while it is open (a class on the
  // root works where `:has()` does not), and the notices of the page go under the map's own plates.
  useLayoutEffect(() => {
    document.documentElement.classList.add('tt-ed-mode')
    return () => document.documentElement.classList.remove('tt-ed-mode')
  }, [])
  useCombatRealtime(campaignId, true)
  const query = useQuery(tabletopQuery(userId, campaignId, sceneId, false, connected))
  const library = useQuery(libraryQuery(userId, campaignId))
  const action = useTabletopAction(campaignId)
  const view = query.data
  if (query.isError && !view)
    return (
      <div className="tt-state" role="alert">
        <p>
          {t(query.error.message === 'gone' ? 'tabletop.error.sceneGone' : 'tabletop.error.load')}
        </p>
        <Button component={Link} to="..?scenes" relative="path" variant="default">
          {t('tabletop.backToLibrary')}
        </Button>
      </div>
    )
  if (!view?.scene) return <div className="tt-state">{t('tabletop.loading')}</div>
  return (
    <EditorBody
      key={view.scene.id}
      campaignId={campaignId}
      view={view as TabletopView & { scene: Scene }}
      cards={library.data?.cards ?? []}
      action={action}
      phone={phone}
      flat={flat}
      stale={query.isError}
      onLeave={() => navigate('..?scenes', { relative: 'path' })}
    />
  )
}

function EditorBody({
  campaignId,
  view,
  cards,
  action,
  phone,
  flat,
  stale,
  onLeave,
}: {
  campaignId: string
  view: TabletopView & { scene: Scene }
  cards: Card[]
  action: ReturnType<typeof useTabletopAction>
  phone: boolean
  flat: boolean
  stale: boolean
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const routeText = useRouteText()
  const { scene, items, live } = view
  const onTable = live.scene_id === scene.id
  const [tool, setToolState] = useState<Tool>('select')
  /** What is chosen: one item opens its card; several move, hide or are hit together. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const setSelectedId = useCallback((id: string | null) => {
    setPicked(new Set(id ? [id] : []))
    setDetail(false)
  }, [])
  const stopSeveral = () => {
    setSeveral(false)
    setSelectedId(null)
    focusBoard()
  }
  /** The full sheet of the chosen creature, beside the map. */
  const [detail, setDetail] = useState(false)
  /** Playing, the furniture stays put and the ground under it moves the map; preparing, it moves. */
  const [mode, setMode] = useState<Mode>(live.scene_id === view.scene.id ? 'play' : 'prepare')
  const [several, setSeveral] = useState(false)
  const [marquee, setMarquee] = useState<[Point, Point] | null>(null)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  /** Tokens waiting for the room or the square where they go. */
  const [placing, setPlacing] = useState<{
    tokens: ItemPatch[]
    spread: boolean
    label: string
  } | null>(null)
  const [hoverRoom, setHoverRoom] = useState<string | null>(null)
  const [hitting, setHitting] = useState<Combatant[] | null>(null)
  const [follow, setFollow] = useState(readFollow)
  // Wide screens open the Tokens panel beside the board; narrower ones keep the board clear.
  const roomy = usePageAtLeast(75)
  const aside = useAside()
  const root = useRef<HTMLDivElement>(null)
  /** The keyboard cursor: a square the arrows move and Enter acts on with the current tool. */
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  /** An item waiting for the square it moves to (the alternative to dragging). */
  const [moving, setMoving] = useState<string | null>(null)
  const [notice, setNotice] = useState<{
    message: string
    /** The last step can be taken back from here. */
    undoable?: boolean
    /** What answers it, on the notice itself. */
    answer?: { label: string; act: () => void }
    brief?: boolean
  } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.brief ? 5_000 : 9_000)
    return () => window.clearTimeout(timer)
  }, [notice])
  const [panel, setPanel] = useState<Panel | null>(
    roomy && live.scene_id !== view.scene.id ? 'tokens' : null,
  )
  // The panel that opened by itself gives its room to the sheet, and has it back after it.
  const [asideSeen, setAsideSeen] = useState(aside)
  const [gave, setGave] = useState(false)
  if (asideSeen !== aside) {
    setAsideSeen(aside)
    const gives = aside && !roomy && panel === 'tokens'
    if (gives) setPanel(null)
    else if (!aside && roomy && gave && panel === null) setPanel('tokens')
    setGave(gives)
  }
  /** What is being dragged: where each piece stood, and how far the finger has gone. */
  const [drag, setDrag] = useState<{
    from: ReadonlyMap<string, { x: number; y: number }>
    lead: string
    at: Point
    dx: number
    dy: number
  } | null>(null)
  /** Steps of the arrow keys not saved yet: one write when they stop. */
  const [aligned, setAligned] = useState<{ offset_x?: number; offset_y?: number } | null>(null)
  const alignTimer = useRef(0)
  const [stepped, setStepped] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map())
  const steppedTimer = useRef(0)
  const longPress = useRef(0)
  const [measure, setMeasure] = useState<Point[]>([])
  const [measureEnd, setMeasureEnd] = useState<Point | null>(null)
  const [snap, setSnap] = useState(true)
  const [share, setShare] = useState(false)
  const [area, setArea] = useState<AreaSettings>(defaultArea)
  const [areaAt, setAreaAt] = useState<{
    x: number
    y: number
    angle: number
    w?: number
    h?: number
  } | null>(null)
  const [fog, setFog] = useState<FogSettings>(defaultFog)
  const [stroke, setStroke] = useState<Point[] | null>(null)
  const [box, setBox] = useState<[Point, Point] | null>(null)
  const [propChoice, setPropChoice] = useState<string | null>(null)
  /** RYT-077: where the chosen prop would go, its turn, and the id that picks its picture. */
  const [ghostAt, setGhostAt] = useState<Point | null>(null)
  const [propTurn, setPropTurn] = useState(0)
  const [propId, setPropId] = useState(() => crypto.randomUUID())
  /** RYT-075: the frame prepared before the scene is on the table, its drag and its tap-to-move. */
  const [prepared, setPrepared] = useState<Point | null>(() => preparedView(view.scene.id))
  /** A move sent to the table: shown until the live view changes (the server answered). */
  const [pendingFrame, setPendingFrame] = useState<{
    center: Point
    from: [number | null, number | null]
  } | null>(null)
  /** Whether the board's square cursor was last moved by the keyboard (not a tap or a click). */
  const keyboardCursor = useRef(false)
  /** On touch the preview rises above the finger, so the finger never hides it. */
  const lift = useRef(0)
  const coarse = useMediaQuery('(pointer: coarse)')
  const [frameDrag, setFrameDrag] = useState<{ center: Point; ox: number; oy: number } | null>(null)
  const [frameWaiting, setFrameWaiting] = useState(false)
  const [startView] = useState(() => savedBoardView(view.scene.id))
  const [announce, setAnnounce] = useState('')
  // The same words twice still reach screen readers: a no-break space makes them new.
  const say = useCallback(
    (text: string) => setAnnounce((prev) => (prev === text ? `${text}\u00a0` : text)),
    [],
  )
  const [listenHere, setListenHere] = useState(false)
  const [engine] = useState(() => new TableAudio())
  const pressed = useRef<Item | null>(null)
  const tapped = useRef<Item | null>(null)
  const measureOrigin = useRef<Point | null>(null)
  const [measureStart, setMeasureStart] = useState<Point | null>(null)
  const fights = useMapFights(campaignId, items)
  const { byId } = fights
  const undo = useMapUndo()
  const selectedId = picked.size === 1 ? [...picked][0]! : null
  const selected = items.find((i) => i.id === selectedId) ?? null
  const group = picked.size > 1 ? items.filter((i) => picked.has(i.id)) : []
  // The fight the map follows: the live one, or the one being prepared with most tokens here.
  const fight = useMemo(() => {
    if (fights.live && isLive(fights.live.encounter?.status)) return fights.live
    const here = new Set(items.map((i) => i.combatant_id))
    const count = (list: readonly Combatant[]) => list.filter((c) => here.has(c.id)).length
    return (
      fights.all
        .filter((f) => f.encounter?.status === 'draft' && count(f.combatants) > 0)
        .sort((a, b) => count(b.combatants) - count(a.combatants))[0] ?? null
    )
  }, [fights, items])
  const encounter = fight?.encounter ?? null
  const latest = useRef({ view, fight })
  useEffect(() => {
    latest.current = { view, fight }
  })
  const calibration = fromSetup(live.screen)
  const frame = calibration ? squaresThatFit(calibration) : null
  // On the table the frame shows the live centre exactly as the table screen uses it; before, the
  // prepared one. A move just sent shows at once, until the live view changes.
  const liveCenter: Point | null =
    onTable && live.view_x !== null && live.view_y !== null ? [live.view_x, live.view_y] : null
  const pending =
    pendingFrame &&
    onTable &&
    pendingFrame.from[0] === live.view_x &&
    pendingFrame.from[1] === live.view_y
      ? pendingFrame.center
      : null
  const restCenter: Point = frame
    ? placeFrame(prepared ?? [scene.cols / 2, scene.rows / 2], frame, scene)
    : [scene.cols / 2, scene.rows / 2]
  const frameCenter: Point = frameDrag?.center ?? pending ?? liveCenter ?? restCenter
  // The chosen prop as it would be placed: centred under the pointer or the keyboard cursor.
  const propDef = tool === 'prop' && propChoice ? (propById.get(propChoice) ?? null) : null
  const spot =
    propDef && ghostAt && !frameWaiting && !frameDrag
      ? propFootprint(ghostAt, propDef, propTurn, scene)
      : null
  const ghost = useMemo(
    () =>
      spot && propDef
        ? {
            ...spot,
            id: propId,
            kind: 'prop' as const,
            rotation: propTurn,
            label: null,
            combatant_id: null,
            character_id: null,
            data: { prop: propDef.id },
          }
        : null,
    // The footprint's own numbers: a new point on the same squares keeps the same ghost.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spot?.x, spot?.y, spot?.w, spot?.h, propId, propTurn, propDef],
  )
  /** The preview follows a point; the board re-renders only when its squares change. */
  const aimProp = (p: Point | null) =>
    setGhostAt((g) => {
      if (!p || !propDef) return p
      if (!g) return p
      const a = propFootprint(p, propDef, propTurn, scene)
      const b = propFootprint(g, propDef, propTurn, scene)
      return a.x === b.x && a.y === b.y ? g : p
    })
  // Versions are the prop's pictures at its size; an id picks one (the board varies props by id).
  const versions = propDef ? pictureCount(propDef.id, propDef.w, propDef.h) : 0
  const versionOf = (id: string) => (versions ? Math.abs(Math.trunc(variantOf(id))) % versions : 0)
  /** A new id with the same picture (repeat the chosen version) or another one. */
  const nextPropId = (from: string, same: boolean) => {
    for (let n = 0; n < 60; n++) {
      const id = crypto.randomUUID()
      if (versions < 2 || (versionOf(id) === versionOf(from)) === same) return id
    }
    return crypto.randomUUID()
  }
  // The chosen prop's pictures load as it is chosen: the preview shows each version at once.
  useEffect(() => {
    if (propChoice) void decodePictures(pictureUrls(propChoice), 4000)
  }, [propChoice])
  const turnProp = (by: number) => {
    const next = (propTurn + by + 360) % 360
    setPropTurn(next)
    say(t('tabletop.props.turned', { value: next }))
  }

  const setTool = (next: Tool) => {
    setToolState(next)
    setSeveral(false)
    setNotice(null)
    say(t('tabletop.announce.tool', { tool: t(`tabletop.tool.${next}`) }))
    setMoving(null)
    setFrameWaiting(false)
    if (next !== 'prop') setGhostAt(null)
    setAreaAt(null)
    setStroke(null)
    setBox(null)
    if (next !== 'measure') setMeasureEnd(null)
    if (next === 'prop' && !propChoice) setPanel('props')
  }

  // Every write goes through here: a failure shows in words above the board with a retry.
  const [failure, setFailure] = useState<{
    id: number
    message: string
    retry?: () => void
  } | null>(null)
  const attempts = useRef(0)
  /** Words the DM sees over the map, and hears: a notice that needs nothing goes by itself. */
  const tell = useCallback(
    (message: string) => {
      say(message)
      setNotice({ message, brief: true })
    },
    [say],
  )
  const { push } = undo
  const send = useCallback(
    async (list: readonly TabletopAction[]) => {
      // In order: a later write never swallows an earlier result, and a failed one stops the rest.
      for (const act of list) await action.mutateAsync(act)
    },
    [action],
  )
  const fail = useCallback(
    (id: number, error: unknown, again: () => void) => {
      const code = error instanceof Error ? error.message : 'unavailable'
      setNotice(null)
      setFailure({
        id,
        message: t(failureKey(code)),
        retry: retryable(code) ? again : undefined,
      })
    },
    [t],
  )
  const run = useCallback(
    (
      acts: TabletopAction | TabletopAction[],
      done?: string,
      after?: () => void,
      /** Says it over the map with the way back, not only to a screen reader. */
      show = false,
    ) => {
      const list = (Array.isArray(acts) ? acts : [acts]).map((act) =>
        act.kind === 'putItems' ? { ...act, items: withIds(act.items) } : act,
      )
      const { scene: was, items: before, live: table } = latest.current.view
      const back = undoOf(list, { scene: was, items: before, live: table })
      const id = ++attempts.current
      const attempt = async () => {
        try {
          await send(list)
          setFailure((f) => (f?.id === id ? null : f))
          if (back.length)
            push({
              label: done ?? t('tabletop.undo.change'),
              back: async () => {
                try {
                  await send(back)
                  return 'done'
                } catch (error) {
                  fail(++attempts.current, error, () => void undoLast.current())
                  return 'failed'
                }
              },
            })
          if (done) say(done)
          if (done && show) setNotice({ message: done, undoable: back.length > 0 })
          after?.()
        } catch (error) {
          fail(id, error, () => void attempt())
        }
      }
      onItsWay.current = Promise.allSettled([onItsWay.current, attempt()])
    },
    [send, fail, push, t, say],
  )
  /** The writes on their way: undoing waits for them, so it takes back the last thing done and not the one before. */
  const onItsWay = useRef<Promise<unknown>>(Promise.resolve())
  const undoLast = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    undoLast.current = async () => {
      await onItsWay.current
      const result = await undo.undo()
      if (result?.outcome === 'done') tell(t('tabletop.undo.done', { what: result.label }))
      else if (result?.outcome === 'gone') tell(t('tabletop.undo.gone', { what: result.label }))
    }
  })
  const put = useCallback(
    (patch: ItemPatch[], message?: string, show = false) =>
      run({ kind: 'putItems', sceneId: scene.id, items: patch }, message, undefined, show),
    [run, scene.id],
  )
  /** The map framed itself on the fight, or somebody touched it first and it stays where it is. */
  const framed = useRef(Boolean(startView))
  /** The fight starts from here: the map goes to it wherever the DM had left it. */
  const wantsFrame = useRef(false)
  // The fight's own writes, from the map: the same runner as its console, each with its way back.
  const runner = useRunner(campaignId)
  const fightLine = useRef<Promise<unknown>>(Promise.resolve())
  /** One after another, in the order they were asked for. */
  const fightRun: Run = (act, onResult) => {
    const mine = fightLine.current.then(() => fightWrite(act, onResult))
    fightLine.current = mine.catch(() => {})
    onItsWay.current = Promise.allSettled([onItsWay.current, mine])
    return mine
  }
  const fightWrite: Run = async (act, onResult) => {
    const before = latest.current.fight
    let result: Parameters<NonNullable<typeof onResult>>[0] | null = null
    const ok = await runner.run(act, (value) => {
      result = value
      onResult?.(value)
    })
    if (!ok) return false
    const names = new Map((before?.combatants ?? []).map((c) => [c.id, c.name]))
    const step = (label: string, back: Parameters<Run>[0]) =>
      push({ label, back: async () => ((await runner.run(back)) ? 'done' : 'failed') })
    if (act.kind === 'hp') {
      // It goes back through the fight's log, where the server keeps what each hit changed.
      const known = new Set((before?.events ?? []).map((e) => e.id))
      const list = act.hits.map((h) => `${names.get(h.combatant_id) ?? ''}: ${h.amount}`).join(', ')
      push({
        label: t(`combat.hp.applied.${act.mode}`, { list }),
        back: async () => {
          const found = undoableHits(latest.current.fight?.events ?? [], act, known)
          if (!found.length) return 'gone'
          for (const event of found)
            if (!(await runner.run({ kind: 'undo', eventId: event.id }))) return 'failed'
          return 'done'
        },
      })
    } else if (act.kind === 'turn')
      step(t('tabletop.undo.turn'), {
        ...act,
        direction: act.direction === 1 ? -1 : 1,
        expected: (result as { active_combatant?: string | null } | null)?.active_combatant ?? null,
      })
    else if (act.kind === 'condition')
      step(
        t('tabletop.undo.condition', {
          name: names.get(act.combatantId) ?? '',
          condition: t(`srd.condition.${act.condition}`),
        }),
        { ...act, enabled: !act.enabled },
      )
    else if (act.kind === 'update' && act.patch.hidden !== undefined)
      step(
        t(act.patch.hidden ? 'tabletop.undo.hid' : 'tabletop.undo.showed', {
          name: names.get(act.combatantId) ?? '',
        }),
        { ...act, patch: { hidden: !act.patch.hidden } },
      )
    else if (act.kind === 'status' && act.status === 'initiative') {
      step(t('combat.flow.askInitiative'), { ...act, status: 'draft' })
      // RYT-282: its map goes to the table, and the party's tokens join the fight.
      const { acts, unplaced } = startOnTable(
        latest.current.view,
        before?.combatants ?? [],
        frame ? frameCenter : null,
      )
      if (acts.length) run(acts, t('tabletop.fight.onTable', { name: scene.name }), undefined, true)
      if (unplaced) tell(t('tabletop.fight.unplaced', { count: unplaced }))
      setMode('play')
      setPanel(null)
      // The party was just placed with the fight, and the map goes to where it is.
      setPlacing(null)
      setMoving(null)
      setHoverRoom(null)
      framed.current = false
      wantsFrame.current = true
    }
    return true
  }
  /** A hit was applied: said over the map, with its way back at hand. */
  const onHit = (hit: MapHit) => setNotice({ message: hit.said, undoable: true })
  const showTools = useShow()
  /** The story card of an event goes to everybody by itself: if it cannot, the event still stands. */
  const showEventCard = ({ title, body, image_path }: Card) => {
    const id = ++attempts.current
    const attempt = async (retry = false) => {
      try {
        await showTools?.showCardToAll({ title, body, image_path }, retry)
        setFailure((f) => (f?.id === id ? null : f))
      } catch (error) {
        const reason = error instanceof ShowError ? error.reason : 'unavailable'
        // What only changes something first, or somebody else, says what; the rest is tried again.
        const explained = reason === 'quota' || reason === 'rate' || reason === 'forbidden'
        // Without an answer nobody knows whether it was shown: it is not said that it was not.
        const words: string[] =
          reason === 'lost'
            ? [t('showing.error.lost')]
            : [t('tabletop.event.cardFailed', { title })]
        if (explained) words.push(t(`showing.error.${reason}`))
        // On a phone the event's sheet covers the board, where this is said.
        if (phone) setSelectedId(null)
        setNotice(null)
        setFailure({
          id,
          message: words.join(' '),
          retry: reason === 'forbidden' ? undefined : () => void attempt(true),
        })
      }
    }
    void attempt()
  }
  const fireEvent = (item: Item, reset: boolean) => {
    const wanted = item.kind === 'event' ? item.secret?.actions?.card_id : undefined
    // Without the tools, or before the cards are read, the map shows it as it always did.
    const card = showTools && !reset ? cards.find(({ id }) => id === wanted) : undefined
    run(
      { kind: 'fireEvent', itemId: item.id, reset, withCard: !card },
      t(reset ? 'tabletop.announce.eventReset' : 'tabletop.announce.eventFired'),
      card && (() => showEventCard(card)),
    )
  }
  const live_ = (patch: TabletopAction & { kind: 'live' }) => run(patch)
  /** The party stays in the middle of the table: after it moves, the frame goes along if it must. */
  const followParty = (moved: readonly ItemPatch[]) => {
    if (!follow || !frame || !onTable) return
    const at = new Map(moved.map((patch) => [patch.id, patch]))
    const party = items.flatMap((item) => {
      if (item.kind !== 'token' || item.hidden) return []
      const c = combatantOf(item, byId)
      if (!item.character_id && c?.kind !== 'character') return []
      const to = at.get(item.id)
      return [{ x: to?.x ?? item.x, y: to?.y ?? item.y, w: item.w, h: item.h }]
    })
    if (!party.length) return
    const left = Math.min(...party.map((p) => p.x))
    const right = Math.max(...party.map((p) => p.x + p.w))
    const top = Math.min(...party.map((p) => p.y))
    const bottom = Math.max(...party.map((p) => p.y + p.h))
    // Two squares of margin on every side: the screen moves seldom, and never under a miniature in sight.
    const inside =
      left >= frameCenter[0] - frame.cols / 2 + 2 &&
      right <= frameCenter[0] + frame.cols / 2 - 2 &&
      top >= frameCenter[1] - frame.rows / 2 + 2 &&
      bottom <= frameCenter[1] + frame.rows / 2 - 2
    if (inside) return
    const [x, y] = placeFrame([(left + right) / 2, (top + bottom) / 2], frame, scene)
    if (x === frameCenter[0] && y === frameCenter[1]) return
    setPendingFrame({ center: [x, y], from: [live.view_x, live.view_y] })
    void send([{ kind: 'live', patch: { view_x: x, view_y: y } }]).catch(() => {})
  }
  /** Move what the table shows: live when the scene is on the table, prepared otherwise. */
  const moveFrame = (to: Point) => {
    setFrameWaiting(false)
    if (!frame) return
    const [x, y] = placeFrame(to, frame, scene)
    // In words: the columns and rows the table shows (counted from 1, inside the map).
    const range = {
      c1: Math.max(1, Math.round(x - frame.cols / 2) + 1),
      c2: Math.min(scene.cols, Math.round(x + frame.cols / 2)),
      r1: Math.max(1, Math.round(y - frame.rows / 2) + 1),
      r2: Math.min(scene.rows, Math.round(y + frame.rows / 2)),
    }
    if (!onTable) {
      setPrepared([x, y])
      savePreparedView(scene.id, [x, y])
      return say(t('tabletop.frame.prepared', range))
    }
    setPendingFrame({ center: [x, y], from: [live.view_x, live.view_y] })
    // The players' screen moved: the DM can put it back.
    run(
      { kind: 'live', patch: { view_x: x, view_y: y } },
      t('tabletop.frame.moved', range),
      undefined,
      true,
    )
  }

  // Entering the editor puts focus inside it, where its tool letters work (WCAG 2.1.4).
  // Not from under the hands of whoever is writing beside the map while it loads (RYT-268).
  useEffect(() => {
    const at = document.activeElement
    if (!root.current?.contains(at) && !at?.closest('aside, [role="dialog"]'))
      root.current?.querySelector<HTMLElement>('.tt-title')?.focus({ preventScroll: true })
  }, [])

  // Listening locally follows the live audio state on the DM's device.
  useEffect(() => {
    const audio = engine
    if (!listenHere) {
      audio.setAmbience(null)
      audio.setTrack(null, true)
      return
    }
    void audio.unlock().then(() => {
      audio.setVolume(live.volume / 100)
      audio.setAmbience(live.playing ? live.ambience : null)
    })
  }, [engine, listenHere, live.ambience, live.playing, live.volume])
  useEffect(() => () => engine.dispose(), [engine])

  const nameOf = (item: Item): string =>
    (item.kind === 'door'
      ? t('tabletop.door.title', { state: t(`tabletop.door.${item.data.state}`) })
      : null) ??
    combatantOf(item, byId)?.name ??
    item.label ??
    (item.kind === 'prop'
      ? t(`tabletop.prop.${item.data.prop}` as never)
      : t(`tabletop.kind.${item.kind}`))

  /** The item drawn on a point, the way it reads on the board: tokens over pins over props. */
  const itemAt = (p: Point): Item | null => {
    const [cx, cy] = [Math.floor(p[0]), Math.floor(p[1])]
    const inside = (i: Item) => p[0] >= i.x && p[0] < i.x + i.w && p[1] >= i.y && p[1] < i.y + i.h
    const top = [...items].reverse()
    return (
      top.find((i) => i.kind === 'token' && inside(i)) ??
      top.find((i) => (i.kind === 'note' || i.kind === 'event') && inside(i)) ??
      top.find((i) => i.kind === 'door' && Math.hypot(i.x - p[0], i.y - p[1]) < 0.6) ??
      top.find((i) => i.kind === 'prop' && inside(i)) ??
      top.find(
        (i) =>
          i.kind === 'area' &&
          areaCells(i as AreaPlacement, scene.cols, scene.rows).some(
            ([x, y]) => x === cx && y === cy,
          ),
      ) ??
      null
    )
  }

  const focusBoard = () => root.current?.querySelector<HTMLElement>('.tt-viewport')?.focus()
  /** A selection made from the keyboard takes focus to the inspector and says so. */
  const focusInspector = (item: Item) => {
    say(t('tabletop.selectedAnnounce', { name: nameOf(item) }))
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.tt-inspector-title, .map-card-name')?.focus(),
    )
  }
  const closeInspector = () => {
    setSelectedId(null)
    if (!phone) focusBoard()
  }

  /** Measuring: a drag measures from where it started; a tap adds a waypoint. */
  const addRoute = (start: Point, at: Point, moved: boolean) => {
    const next = moved ? [start, at] : [...measure, at]
    const unique = next
      .filter((q, i) => i === 0 || q[0] !== next[i - 1]![0] || q[1] !== next[i - 1]![1])
      .slice(-16)
    setMeasure(unique)
    if (unique.length > 1) {
      const result = measurePath(unique)
      say(routeText(result).spoken)
      if (share)
        live_({ kind: 'live', patch: { measure: { points: unique as [number, number][] } } })
    } else say(t('tabletop.measure.started'))
  }

  const fogRoom = (p: Point) => {
    const rooms = scene.rooms ?? []
    const numbers = roomNumbers(rooms)
    const room = roomAt(rooms, p)
    if (!room) return tell(t('tabletop.fog.noRoom'))
    const acts: TabletopAction[] = [
      { kind: 'fog', sceneId: scene.id, op: { mode: fog.mode, shape: 'room', room: room.id } },
    ]
    // RYT-068: the square just behind a secret door belongs to no area, so neither side shows what
    // is beyond it. Once both sides are revealed (the door was found), it is revealed as well, so
    // tokens crossing it stay in view.
    if (fog.mode === 'reveal')
      for (const door of items) {
        if (door.kind !== 'door' || !door.data.rooms?.includes(room.id)) continue
        const other = rooms.find((r) => r.id !== room.id && door.data.rooms!.includes(r.id))
        if (!other || !areaRevealed(scene.fog, other)) continue
        const square = doorSquares(door).find(([x, y]) => !roomAt(rooms, [x + 0.5, y + 0.5]))
        if (square)
          acts.push({
            kind: 'fog',
            sceneId: scene.id,
            op: { mode: 'reveal', shape: 'rect', x: square[0], y: square[1], w: 1, h: 1 },
          })
      }
    const number = numbers.get(room.id)!
    const name = t(number.passage ? 'tabletop.room.passage' : 'tabletop.room.name', {
      n: number.n,
    })
    run(
      acts,
      t(fog.mode === 'reveal' ? 'tabletop.fog.revealed' : 'tabletop.fog.hidden', { name }),
      undefined,
      true,
    )
  }

  const fogBox = (a: Point, b: Point) => {
    const x = Math.floor(Math.min(a[0], b[0]))
    const y = Math.floor(Math.min(a[1], b[1]))
    const w = Math.max(1, Math.ceil(Math.max(a[0], b[0])) - x)
    const h = Math.max(1, Math.ceil(Math.max(a[1], b[1])) - y)
    run(
      { kind: 'fog', sceneId: scene.id, op: { mode: fog.mode, shape: 'rect', x, y, w, h } },
      t(fog.mode === 'reveal' ? 'tabletop.fog.revealedPart' : 'tabletop.fog.hiddenPart'),
    )
    setBox(null)
  }

  const areaAround = (p: Point, token: Item | null) => {
    if (area.shape === 'emanation') {
      const center: Point = token ? [token.x + token.w / 2, token.y + token.h / 2] : cellCenter(p)
      return { x: center[0], y: center[1], angle: 0, w: token?.w ?? 1, h: token?.h ?? 1 }
    }
    return { x: Math.round(p[0]), y: Math.round(p[1]), angle: areaAt?.angle ?? 0 }
  }

  /** A tap (or Enter on the cursor) with a placing tool. */
  const placeAt = (p: Point) => {
    const [cx, cy] = [Math.floor(p[0]), Math.floor(p[1])]
    if (tool === 'door') {
      const door = itemAt(p)
      if (door?.kind === 'door') return activate(door)
      const edge = nearestEdge(p)
      put(
        [
          {
            kind: 'door',
            x: edge.x,
            y: edge.y,
            w: 1,
            h: 0.25,
            rotation: edge.rotation,
            data: { state: 'closed' },
          },
        ],
        t('tabletop.announce.door'),
      )
    } else if (tool === 'note' || tool === 'event') {
      const id = crypto.randomUUID()
      put([
        {
          id,
          kind: tool,
          x: cx,
          y: cy,
          w: 1,
          h: 1,
          label: t(tool === 'note' ? 'tabletop.note.untitled' : 'tabletop.event.untitled'),
          data: tool === 'event' ? { fired: false } : {},
        },
      ])
      setSelectedId(id)
    } else if (tool === 'prop') {
      const definition = propChoice ? propById.get(propChoice) : null
      if (!definition) return setPanel('props')
      const place = propFootprint(p, definition, propTurn, scene)
      const id = propId
      const name = t(`tabletop.prop.${definition.id}` as never)
      run(
        {
          kind: 'putItems',
          sceneId: scene.id,
          items: [
            { id, kind: 'prop', ...place, rotation: propTurn, data: { prop: definition.id } },
          ],
        },
        t('tabletop.props.placed', { name }),
        undefined,
        true,
      )
      // The next one repeats the chosen picture; mirror and turn still vary it by its new id.
      setPropId(nextPropId(id, true))
    } else if (tool === 'ping') {
      live_({
        kind: 'live',
        patch: { ping: { x: Number(p[0].toFixed(2)), y: Number(p[1].toFixed(2)) } },
      })
      say(t('tabletop.announce.ping'))
    }
  }

  /** The move that replaces a drag: the waiting item goes to the chosen square. */
  const moveTo = (p: Point) => {
    const item = items.find((i) => i.id === moving)
    setMoving(null)
    if (!item) return
    if (item.locked) return tell(t('tabletop.announce.locked'))
    const name = nameOf(item)
    if (item.kind === 'door') {
      const edge = nearestEdge(p)
      return put(
        [{ id: item.id, x: edge.x, y: edge.y, rotation: edge.rotation }],
        t('tabletop.announce.moved', { name }),
      )
    }
    const [x, y] =
      item.kind === 'area'
        ? item.data.shape === 'emanation'
          ? cellCenter(p)
          : [Math.round(p[0]), Math.round(p[1])]
        : [
            clamp(Math.floor(p[0]), 0, scene.cols - Math.min(item.w, scene.cols)),
            clamp(Math.floor(p[1]), 0, scene.rows - Math.min(item.h, scene.rows)),
          ]
    moveItems([{ id: item.id, x, y }], t('tabletop.announce.moved', { name }))
  }
  /** Moves of tokens and objects: the party may take the table along, and a wall is pointed out. */
  const moveItems = (patches: ItemPatch[], message: string) => {
    const off = patches.some((patch) => {
      const item = items.find((i) => i.id === patch.id)
      return item?.kind === 'token' && !standsOnFloor(scene, { ...item, x: patch.x!, y: patch.y! })
    })
    put(patches, message)
    if (off) setNotice({ message: t('tabletop.move.offFloor'), undoable: true })
    followParty(patches)
  }

  /** The place each waiting token takes around a point: on free floor, in the room pointed at. */
  const dropSide = (p: Point) => {
    if (!placing) return
    const { spread } = placing
    // Somebody may have got a token since: nobody stands on the map twice.
    const tokens = placing.tokens.filter(
      (token) =>
        !items.some(
          (i) =>
            i.kind === 'token' &&
            ((token.combatant_id && i.combatant_id === token.combatant_id) ||
              (token.character_id && i.character_id === token.character_id)),
        ),
    )
    if (scene.rooms?.length && !isFloor(scene, Math.floor(p[0]), Math.floor(p[1])))
      return tell(t('tabletop.place.noFloor'))
    const spots = placeTokens({
      scene,
      items,
      at: p,
      sizes: tokens.map((token) => token.w ?? 1),
      spread,
    })
    const placed = tokens.flatMap((token, i) =>
      spots[i] ? [{ ...token, x: spots[i][0], y: spots[i][1] }] : [],
    )
    setPlacing(null)
    setHoverRoom(null)
    if (!placed.length) return tell(t('tabletop.place.full'))
    const words =
      placed.length < tokens.length
        ? t('tabletop.place.some', { count: placed.length, total: tokens.length })
        : t('tabletop.announce.placed', { count: placed.length })
    put(placed, words, true)
    linkPlan(placed)
  }
  /** A prepared fight placed on this map keeps it: starting it from Combat brings the map along. */
  const drafted = encounter?.status === 'draft' ? encounter : null
  const { state: authState } = useAuth()
  const plan = useQuery({
    ...encounterPlanQuery(authState.user!.id, campaignId, drafted?.id ?? ''),
    enabled: Boolean(drafted),
  })
  const savePlan = useSaveEncounterPlan(campaignId)
  const planTries = useRef(0)
  const linkPlan = (placed: readonly ItemPatch[]) => {
    if (placed.some((token) => token.combatant_id)) planTries.current = 2
  }
  useEffect(() => {
    if (!planTries.current || !drafted || !plan.data || plan.isFetching || savePlan.isPending)
      return
    planTries.current -= 1
    if (plan.data.sceneId) return void (planTries.current = 0)
    savePlan.mutate(
      {
        encounterId: drafted.id,
        revision: drafted.revision,
        sceneId: scene.id,
        reward: plan.data.reward,
        attendees: null,
      },
      { onSuccess: () => (planTries.current = 0) },
    )
  })

  // Where the plates of the top end and those of the bottom begin: the page's notices, the panel, the card and
  // the map's own words keep between them, at any size of letter.
  const [plates, setPlates] = useState({ top: 124, bottom: 88, row: true })
  const [cardHeight, setCardHeight] = useState(260)
  const topRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const [top, bottom] = [topRef.current, bottomRef.current]
    if (!top || !bottom) return
    const root = document.documentElement
    const read = () => {
      const letter = Number.parseFloat(getComputedStyle(root).fontSize) || 16
      const next = {
        // The turn and the corner's keys fit in one row, at the reader's size of letter.
        row: bottom.offsetWidth / letter >= 72,
        top: Math.round(top.offsetTop + top.offsetHeight + 8),
        bottom:
          Math.round(window.innerHeight - bottom.offsetTop - bottom.offsetHeight) +
          Math.max(46, bottom.offsetHeight) +
          8,
      }
      root.style.setProperty('--tt-ed-top', `${next.top}px`)
      root.style.setProperty('--tt-ed-bottom', `${next.bottom}px`)
      setPlates((was) =>
        was.top === next.top && was.bottom === next.bottom && was.row === next.row ? was : next,
      )
    }
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(top)
    sizes.observe(bottom)
    return () => {
      sizes.disconnect()
      root.style.removeProperty('--tt-ed-top')
      root.style.removeProperty('--tt-ed-bottom')
    }
  }, [phone])
  const cardRef = useCallback((node: HTMLElement | null) => {
    if (!node) return
    const size = new ResizeObserver(() => setCardHeight(node.offsetHeight))
    size.observe(node)
    return () => size.disconnect()
  }, [])
  /** A narrow window has no room beside the token: the card sits at the bottom, as on a phone. */
  const low = !usePageAtLeast(62) && !phone
  const roomForAll = usePageAtLeast(90)
  const chosenFighter = selected?.kind === 'token' ? combatantOf(selected, byId) : undefined
  const carded =
    !detail && Boolean(chosenFighter && fight?.combatants.some((c) => c.id === chosenFighter.id))
  const insets: Insets = flat
    ? { top: encounter ? 84 : 72, right: carded ? 344 : 0, bottom: 74, left: 0 }
    : phone
      ? {
          top: encounter ? 172 : 72,
          right: 0,
          bottom: (encounter ? 84 : 76) + (carded ? 236 : 0),
          left: 0,
        }
      : {
          top: encounter ? 124 : 80,
          right: panel && roomy ? 460 : 12,
          bottom: 88 + (carded && low ? 280 : 0),
          left: 96,
        }
  const board = useBoardView(
    { cols: scene.cols, rows: scene.rows },
    {
      onStart: (p, event) => {
        framed.current = true
        const item = pressed.current
        pressed.current = null
        tapped.current = null
        // RYT-075: with Select, the frame's handle moves what the table shows.
        if (
          frame &&
          tool === 'select' &&
          event.target instanceof Element &&
          event.target.closest('[data-frame-handle]')
        ) {
          setFrameDrag({
            center: frameCenter,
            ox: p[0] - frameCenter[0],
            oy: p[1] - frameCenter[1],
          })
          return true
        }
        // Waiting for the frame's square: a tap answers it (onTap), a drag still pans the map.
        if (frameWaiting) return false
        if (tool === 'prop' && propChoice) {
          lift.current = event.pointerType === 'touch' ? 48 / (U * board.view.z) : 0
          aimProp([p[0], p[1] - lift.current])
          return true
        }
        if (tool === 'door' && item?.kind === 'door') {
          tapped.current = item
          return true
        }
        if (tool === 'select') {
          // A waiting move or a side to place takes the next tap; a drag still moves the map.
          if (moving || placing) return false
          const adds = event.shiftKey || event.ctrlKey || event.metaKey || several
          if (!item) {
            if (!adds) return false
            setMarquee([p, p])
            return true
          }
          // Holding a finger on something opens its menu, as the right button does.
          if (event.pointerType !== 'mouse') {
            const { clientX, clientY } = event
            window.clearTimeout(longPress.current)
            longPress.current = window.setTimeout(() => {
              tapped.current = null
              setDrag(null)
              setMenu({ item, x: clientX, y: clientY, held: true })
            }, 550)
          }
          // While playing, furniture is ground: what is dragged from it is the map.
          if (item.kind === 'prop' && mode === 'play') return false
          const still =
            item.locked ||
            item.kind === 'door' ||
            item.kind === 'area' ||
            (mode === 'play' && (item.kind === 'note' || item.kind === 'event'))
          tapped.current = item
          if (still) return true
          // Dragging one of several takes them all along.
          const together =
            picked.has(item.id) && picked.size > 1
              ? items.filter((i) => picked.has(i.id) && !i.locked && i.kind !== 'door')
              : [item]
          setDrag({
            from: new Map(together.map((i) => [i.id, { x: i.x, y: i.y }])),
            lead: item.id,
            at: p,
            dx: 0,
            dy: 0,
          })
          return true
        }
        if (tool === 'measure') {
          measureOrigin.current = snap ? cellCenter(p) : p
          setMeasureStart(measureOrigin.current)
          return true
        }
        if (tool === 'area') {
          setAreaAt(areaAround(p, item?.kind === 'token' ? item : null))
          return true
        }
        if (tool === 'fog') {
          if (!scene.fog_enabled) return false
          if (fog.shape === 'brush') setStroke([p])
          if (fog.shape === 'rect') setBox([p, p])
          return true
        }
        return true
      },
      onStir: () => window.clearTimeout(longPress.current),
      onMove: (p) => {
        if (frameDrag && frame) {
          setFrameDrag((d) =>
            d ? { ...d, center: placeFrame([p[0] - d.ox, p[1] - d.oy], frame, scene) } : d,
          )
          return
        }
        if (tool === 'prop' && propChoice) aimProp([p[0], p[1] - lift.current])
        else if (marquee) setMarquee([marquee[0], p])
        else if (drag) setDrag((d) => (d ? { ...d, dx: p[0] - d.at[0], dy: p[1] - d.at[1] } : d))
        else if (tool === 'measure') setMeasureEnd(snap ? cellCenter(p) : p)
        else if (tool === 'area' && areaAt && area.shape !== 'emanation') {
          const raw = angleTo([areaAt.x, areaAt.y], p)
          setAreaAt({ ...areaAt, angle: Math.round(raw / 15) * 15 })
        } else if (tool === 'fog' && stroke) {
          const last = stroke.at(-1)!
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.3 && stroke.length < 400)
            setStroke([...stroke, p])
        } else if (tool === 'fog' && box) setBox([box[0], p])
      },
      onEnd: (p, moved, event) => {
        if (frameDrag) {
          const done = frameDrag
          setFrameDrag(null)
          // From the release point (the last move may not have rendered yet).
          if (moved) moveFrame([p[0] - done.ox, p[1] - done.oy])
          else if (frameWaiting) {
            // A second tap on the tab cancels the wait.
            setFrameWaiting(false)
            say(t('tabletop.frame.cancelled'))
          } else {
            setFrameWaiting(true)
            say(t('tabletop.frame.waiting'))
          }
          return
        }
        // Touch places the prop where the finger lifts (the preview above it); off the map, nothing.
        if (tool === 'prop' && propChoice) {
          const at: Point = [p[0], p[1] - lift.current]
          const touch = lift.current > 0
          lift.current = 0
          if (at[0] < 0 || at[1] < 0 || at[0] > scene.cols || at[1] > scene.rows) {
            setGhostAt(null)
            return tell(t('tabletop.props.offMap'))
          }
          placeAt(at)
          if (touch) setGhostAt(null)
          return
        }
        if (marquee) {
          const [a, b] = [marquee[0], p]
          setMarquee(null)
          const [x1, x2] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])]
          const [y1, y2] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])]
          const caught = items.filter(
            (i) =>
              (i.kind === 'token' || (i.kind === 'prop' && mode === 'prepare')) &&
              i.x < x2 &&
              i.x + i.w > x1 &&
              i.y < y2 &&
              i.y + i.h > y1,
          )
          if (!moved || !caught.length) return
          setDetail(false)
          setPicked(new Set([...picked, ...caught.map((i) => i.id)]))
          say(t('tabletop.group.count', { count: caught.length }))
          return
        }
        if (drag && moved) {
          const done = drag
          setDrag(null)
          tapped.current = null
          const patches = [...done.from].flatMap(([id, start]) => {
            const item = items.find((i) => i.id === id)
            if (!item) return []
            const [x, y] = snapItem(start.x + done.dx, start.y + done.dy, item.w, item.h)
            const to = {
              x: clamp(x, 0, scene.cols - Math.min(item.w, scene.cols)),
              y: clamp(y, 0, scene.rows - Math.min(item.h, scene.rows)),
            }
            return to.x === item.x && to.y === item.y ? [] : [{ id, ...to }]
          })
          if (!patches.length) return
          const lead = items.find((i) => i.id === done.lead)!
          moveItems(
            patches,
            patches.length > 1
              ? t('tabletop.group.moved', { count: patches.length })
              : t('tabletop.announce.moved', { name: nameOf(lead) }),
          )
          return
        }
        if (tool === 'select') {
          setDrag(null)
          const item = tapped.current
          tapped.current = null
          if (!item || moved) {
            if (item?.locked) tell(t('tabletop.announce.locked'))
            return
          }
          if (event.shiftKey || event.ctrlKey || event.metaKey || several) return toggle(item)
          activate(item)
          return
        }
        if (tool === 'measure') {
          const at = snap ? cellCenter(p) : p
          const start = measureOrigin.current ?? at
          measureOrigin.current = null
          setMeasureStart(null)
          setMeasureEnd(null)
          addRoute(start, at, moved)
          return
        }
        if (tool === 'door' && tapped.current?.kind === 'door') {
          const door = tapped.current
          tapped.current = null
          if (!moved) activate(door)
          return
        }
        if (tool === 'area') return
        if (tool === 'fog') {
          if (!scene.fog_enabled) return
          if (fog.shape === 'room') fogRoom(p)
          else if (fog.shape === 'brush' && stroke) {
            run({
              kind: 'fog',
              sceneId: scene.id,
              op: {
                mode: fog.mode,
                shape: 'brush',
                r: fog.radius,
                points: [...stroke, p]
                  .slice(0, 400)
                  .map(
                    ([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))] as [number, number],
                  ),
              },
            })
            setStroke(null)
          } else if (fog.shape === 'rect' && box) fogBox(box[0], p)
          return
        }
        if (!moved) placeAt(p)
      },
      onTap: (p) => {
        if (frameWaiting) return moveFrame(p)
        if (placing) return dropSide(p)
        if (moving) return moveTo(p)
        if (tool === 'select') setSelectedId(null)
      },
      onHover: (p) => {
        if (placing) {
          setHoverRoom((p && roomAt(scene.rooms ?? [], p)?.id) ?? null)
          return
        }
        if (tool !== 'prop' || !p) return setGhostAt(null)
        aimProp(p)
      },
      onCancel: () => {
        setMarquee(null)
        setFrameDrag(null)
        setDrag(null)
        setStroke(null)
        setBox(null)
        measureOrigin.current = null
        setMeasureStart(null)
        setMeasureEnd(null)
      },
    },
    tool === 'select',
    { insets, start: startView },
  )
  // A fight opens on its creatures, at a size where they read; a map without one, whole. The key that fits
  // the map is one tap away, and a view the DM left is kept.
  useLayoutEffect(() => {
    if (framed.current || mode !== 'play' || !encounter) return
    if (board.interacted() && !wantsFrame.current) return
    const box = board.box()
    if (!box?.width) return
    const region = tokensRegion(
      items.filter((i) => i.kind === 'token' && combatantOf(i, byId) && !i.hidden),
      scene.cols,
      scene.rows,
    )
    // Started a moment ago, its tokens are still on their way.
    if (!region && wantsFrame.current) return
    framed.current = true
    wantsFrame.current = false
    if (!region) return
    const at = fitRegion(
      {
        w: box.width - insets.left - insets.right,
        h: box.height - insets.top - insets.bottom,
      },
      region,
      U,
      1,
    )
    if (!flat || at.z * U >= 28)
      return board.place({ z: at.z, x: at.x + insets.left, y: at.y + insets.top }, true)
    // In a low window the whole fight would be too small to touch: it opens on whoever acts.
    const first =
      items.find((i) => i.kind === 'token' && combatantOf(i, byId)?.is_active) ??
      items.find((i) => i.kind === 'token' && combatantOf(i, byId) && !i.hidden)!
    const square = 32
    board.place(
      {
        z: square / U,
        x: (box.width + insets.left - insets.right) / 2 - (first.x + first.w / 2) * square,
        y: (box.height + insets.top - insets.bottom) / 2 - (first.y + first.h / 2) * square,
      },
      true,
    )
  })
  // The card that opens never covers the creature it is about.
  const cardedId = carded ? selectedId : null
  useEffect(() => {
    const item = items.find((i) => i.id === cardedId)
    if (item && (phone || low)) board.reveal(item.x, item.y, item.w, item.h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardedId, phone, low])
  // The way back from Combat finds the map as it was left.
  const leftAt = useRef(board.view)
  useEffect(() => {
    leftAt.current = board.view
  })
  useEffect(() => {
    const id = scene.id
    return () => {
      if (board.interacted()) saveBoardView(id, leftAt.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.id])

  const toggle = (item: Item) => {
    const next = new Set(picked)
    if (next.has(item.id)) next.delete(item.id)
    else next.add(item.id)
    setDetail(false)
    setPicked(next)
    say(t('tabletop.group.count', { count: next.size }))
  }

  /** Opening a door reveals the rooms it joins when the scene has fog, unless told not to. */
  const setDoor = (
    item: Item,
    state: DoorState,
    secret = item.kind === 'door' ? Boolean(item.data.secret) : false,
    reveal = true,
  ) => {
    if (item.kind !== 'door') return
    // One action, in order, so a door that fails to open reveals nothing.
    const rooms: TabletopAction[] =
      state === 'open' &&
      reveal &&
      scene.fog_enabled &&
      !scene.visibility?.vision &&
      !scene.visibility?.lighting
        ? (item.data.rooms ?? []).map((room) => ({
            kind: 'fog' as const,
            sceneId: scene.id,
            op: { mode: 'reveal' as const, shape: 'room' as const, room },
          }))
        : []
    run(
      [
        {
          kind: 'putItems',
          sceneId: scene.id,
          items: [
            {
              id: item.id,
              data: { ...item.data, state, secret: state === 'open' ? false : secret },
            },
          ],
        },
        ...rooms,
      ],
      t(
        state === 'open'
          ? rooms.length
            ? 'tabletop.door.opened'
            : 'tabletop.announce.door_open'
          : state === 'locked'
            ? 'tabletop.door.nowLocked'
            : 'tabletop.announce.door_closed',
      ),
      undefined,
      true,
    )
  }
  const activate = (item: Item) => {
    if (item.kind === 'door') {
      if (item.data.state === 'locked') {
        if (!phone && mode === 'prepare') setSelectedId(item.id)
        say(t('tabletop.door.isLocked'))
        return setNotice({
          message: t('tabletop.door.isLocked'),
          answer: { label: t('tabletop.menu.unlock'), act: () => setDoor(item, 'closed') },
        })
      }
      setDoor(item, item.data.state === 'open' ? 'closed' : 'open')
      // A door is a quick action while playing: the board stays in front.
      if (!phone && mode === 'prepare') setSelectedId(item.id)
      return
    }
    setSelectedId(item.id)
    if (phone) setPanel(null)
  }

  // The board's gesture handler reads which item the press began on.
  const onItemPointerDown = (item: Item) => {
    pressed.current = item
  }

  const removeItems = (gone: readonly Item[]) => {
    const [first] = gone
    if (!first) return
    run(
      { kind: 'deleteItems', sceneId: scene.id, ids: gone.map((i) => i.id) },
      gone.length > 1
        ? t('tabletop.group.removed', { count: gone.length })
        : t('tabletop.announce.removedName', { name: nameOf(first) }),
      undefined,
      true,
    )
    setSelectedId(null)
    setCursor([Math.floor(first.x), Math.floor(first.y)])
    focusBoard()
  }
  const removeItem = (item: Item) => removeItems([item])

  /** Copies beside the first ones; a creature of the fight has only one token, so it is left out. */
  const canCopy = (item: Item) =>
    item.kind === 'prop' ||
    item.kind === 'note' ||
    item.kind === 'event' ||
    (item.kind === 'token' && !item.combatant_id && !item.character_id)
  const copyItems = (list: readonly Item[]) => {
    const copies = withIds(
      list.filter(canCopy).map((item) => {
        const { id: _id, ...rest } = wholeItem(item)
        void _id
        return {
          ...rest,
          x: clamp(item.x + 1, 0, Math.max(0, scene.cols - item.w)),
          y: clamp(item.y + 1, 0, Math.max(0, scene.rows - item.h)),
        }
      }),
    )
    if (!copies.length) return
    put(copies, t('tabletop.group.copied', { count: copies.length }), true)
    setPicked(new Set(copies.map((c) => c.id!)))
  }

  /** The steps of the arrow keys show at once and are saved together when they stop. */
  const saveSteps = useRef(() => {})
  useEffect(() => {
    saveSteps.current = () => {
      window.clearTimeout(steppedTimer.current)
      if (!stepped.size) return
      const patches = [...stepped].map(([id, at]) => ({ id, ...at }))
      const first = items.find((i) => i.id === patches[0]!.id)
      setStepped(new Map())
      moveItems(patches, t('tabletop.announce.moved', { name: first ? nameOf(first) : '' }))
    }
  })
  useEffect(() => () => window.clearTimeout(steppedTimer.current), [])
  const nudge = (item: Item, dx: number, dy: number) => {
    if (item.locked) return tell(t('tabletop.announce.locked'))
    const at = stepped.get(item.id) ?? item
    const next = {
      x: clamp(at.x + dx, -0.5, scene.cols - 0.5),
      y: clamp(at.y + dy, -0.5, scene.rows - 0.5),
    }
    setStepped(new Map(stepped).set(item.id, next))
    board.reveal(next.x, next.y, item.w, item.h)
    window.clearTimeout(steppedTimer.current)
    steppedTimer.current = window.setTimeout(() => saveSteps.current(), 450)
  }

  const onItemKeyDown = (item: Item, event: KeyboardEvent) => {
    // Doors, notes and events are drawn in SVG: Enter and Space activate them like buttons.
    if ((event.key === 'Enter' || event.key === ' ') && item.kind !== 'token') {
      event.preventDefault()
      event.stopPropagation()
      return activate(item)
    }
    const step = event.shiftKey ? 5 : 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    if (moves[event.key]) {
      event.preventDefault()
      event.stopPropagation()
      // Moving keeps the board in front: the inspector opens on Enter or a tap.
      return nudge(item, ...moves[event.key]!)
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      return removeItem(item)
    }
    if (
      event.key.toLowerCase() === 'h' &&
      (item.kind === 'token' || item.kind === 'prop' || item.kind === 'area')
    ) {
      event.preventDefault()
      event.stopPropagation()
      put(
        [{ id: item.id, hidden: !item.hidden }],
        t(item.hidden ? 'tabletop.announce.shown' : 'tabletop.announce.hidden'),
      )
    }
  }

  // Tool letters, Escape and zoom keys work anywhere in the editor except while typing.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'z' &&
        !typing(event.target) &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        event.preventDefault()
        void undoLast.current()
        return
      }
      if (typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return
      // Only while the editor has focus: dialogs, drawers and menus keep their own keys. Safari
      // leaves focus on the page's main landmark (or the body) after a button is clicked, so an
      // element that holds the editor counts too.
      const target = event.target instanceof Node ? event.target : null
      const editor = root.current
      if (!target || !editor || !(editor.contains(target) || target.contains(editor))) return
      // A sheet or dialog open in front of the board keeps the keys even when focus fell behind it.
      if (!editor.contains(target) && document.querySelector('[role="dialog"][aria-modal="true"]'))
        return
      const key = event.key.toLowerCase()
      if (key === 'r' && tool === 'prop' && propChoice) {
        event.preventDefault()
        return turnProp(event.shiftKey ? -90 : 90)
      }
      const found = tools.find((x) => toolKeys[x] === key)
      if (found) {
        event.preventDefault()
        setTool(found)
        return
      }
      if (event.key === 'Escape') {
        if (frameWaiting) {
          setFrameWaiting(false)
          say(t('tabletop.frame.cancelled'))
        } else if (menu) setMenu(null)
        else if (placing) {
          setPlacing(null)
          setHoverRoom(null)
          say(t('tabletop.place.cancelled'))
        } else if (moving) {
          setMoving(null)
          say(t('tabletop.move.cancelled'))
        } else if (measure.length || areaAt || stroke || box) {
          setMeasure([])
          setAreaAt(null)
          setStroke(null)
          setBox(null)
        } else if (several) stopSeveral()
        else if (picked.size) closeInspector()
        else setTool('select')
      } else if (event.key === '+' || event.key === '=') board.zoomAt(1.2)
      else if (event.key === '-') board.zoomAt(1 / 1.2)
      else if (event.key === '0') board.fit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const cursorStart = (): [number, number] => {
    const [x, y] = board.center()
    return [clamp(Math.floor(x), 0, scene.cols - 1), clamp(Math.floor(y), 0, scene.rows - 1)]
  }
  const describe = (cell: [number, number]) => {
    const item = itemAt([cell[0] + 0.5, cell[1] + 0.5])
    return item
      ? t('tabletop.cursor.item', { col: cell[0] + 1, row: cell[1] + 1, name: nameOf(item) })
      : t('tabletop.cursor.at', { col: cell[0] + 1, row: cell[1] + 1 })
  }

  /** Enter on the cursor square: what a tap does there with the current tool. */
  const actAt = (cell: [number, number]) => {
    const p: Point = [cell[0] + 0.5, cell[1] + 0.5]
    if (tool === 'select') {
      if (placing) return dropSide(p)
      if (moving) return moveTo(p)
      const item = itemAt(p)
      if (!item) return say(t('tabletop.cursor.empty'))
      activate(item)
      if (item.kind !== 'door') focusInspector(item)
      return
    }
    if (tool === 'measure') return addRoute(p, p, false)
    if (tool === 'area') {
      const token = itemAt(p)
      const next = areaAround(p, token?.kind === 'token' ? token : null)
      setAreaAt(next)
      const cells = areaCells(
        {
          data: { shape: area.shape, size_ft: area.size, width_ft: area.width, angle: next.angle },
          ...next,
        },
        scene.cols,
        scene.rows,
      )
      return say(t('tabletop.area.previewed', { count: caughtTokens(cells, items).length }))
    }
    if (tool === 'fog') {
      if (!scene.fog_enabled) return tell(t('tabletop.fog.disabled'))
      if (fog.shape === 'room') return fogRoom(p)
      if (fog.shape === 'brush')
        return run({
          kind: 'fog',
          sceneId: scene.id,
          op: { mode: fog.mode, shape: 'brush', r: fog.radius, points: [[p[0], p[1]]] },
        })
      if (!box) {
        setBox([
          [cell[0], cell[1]],
          [cell[0] + 1, cell[1] + 1],
        ])
        return say(t('tabletop.fog.boxStarted'))
      }
      return fogBox(box[0], box[1])
    }
    placeAt(p)
  }

  const onBoardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    const step = event.shiftKey ? 5 : 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const here = cursor ?? cursorStart()
    const delta = moves[event.key]
    if (delta) {
      event.preventDefault()
      const next: [number, number] = [
        clamp(here[0] + delta[0], 0, scene.cols - 1),
        clamp(here[1] + delta[1], 0, scene.rows - 1),
      ]
      setCursor(next)
      keyboardCursor.current = true
      if (tool === 'prop') setGhostAt([next[0] + 0.5, next[1] + 0.5])
      board.reveal(next[0], next[1])
      if (box)
        setBox([box[0], [Math.max(box[0][0], next[0]) + 1, Math.max(box[0][1], next[1]) + 1]])
      return say(describe(next))
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setCursor(here)
      if (frameWaiting) {
        setFrameWaiting(false)
        moveFrame([here[0] + 0.5, here[1] + 0.5])
        return
      }
      actAt(here)
      return
    }
    // The selected item answers Delete and H while the board has focus.
    const target = (cursor ? itemAt([cursor[0] + 0.5, cursor[1] + 0.5]) : null) ?? selected
    if (group.length && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault()
      return removeItems(group)
    }
    if (target && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault()
      return removeItem(target)
    }
    if (
      target &&
      event.key.toLowerCase() === 'h' &&
      (target.kind === 'token' || target.kind === 'prop' || target.kind === 'area')
    ) {
      event.preventDefault()
      put(
        [{ id: target.id, hidden: !target.hidden }],
        t(target.hidden ? 'tabletop.announce.shown' : 'tabletop.announce.hidden'),
      )
    }
  }

  const startMove = (item: Item) => {
    setFrameWaiting(false)
    if (item.locked) return tell(t('tabletop.announce.locked'))
    setMoving(item.id)
    setToolState('select')
    setCursor([
      clamp(Math.floor(item.x), 0, scene.cols - 1),
      clamp(Math.floor(item.y), 0, scene.rows - 1),
    ])
    say(t('tabletop.move.hint', { name: nameOf(item) }))
    // Phones put the board back in front to tap the square; keyboards choose it with the cursor.
    if (phone) setSelectedId(null)
    else focusBoard()
  }

  const areaPlacement = areaAt
    ? {
        data: {
          shape: area.shape,
          size_ft: area.size,
          width_ft: area.width,
          angle: areaAt.angle,
          damage: area.damage,
        },
        x: areaAt.x,
        y: areaAt.y,
        w: areaAt.w,
        h: areaAt.h,
      }
    : null
  const caught = areaPlacement
    ? caughtTokens(areaCells(areaPlacement, scene.cols, scene.rows), items)
    : []
  const measurePoints = measureEnd && measureStart ? [measureStart, measureEnd] : measure

  // What is being dragged: where it would land, how far that is, and whether it is floor.
  const dragLead = drag && (drag.dx || drag.dy) ? items.find((i) => i.id === drag.lead) : undefined
  const dragStart = dragLead && drag!.from.get(dragLead.id)!
  const dragTo =
    dragLead && dragStart
      ? (() => {
          const [x, y] = snapItem(
            dragStart.x + drag!.dx,
            dragStart.y + drag!.dy,
            dragLead.w,
            dragLead.h,
          )
          return { x, y }
        })()
      : null
  const dragOff =
    dragLead?.kind === 'token' && dragTo && !standsOnFloor(scene, { ...dragLead, ...dragTo })
  const dragFar: Point[] | null =
    dragLead && dragStart && dragTo && (dragTo.x !== dragStart.x || dragTo.y !== dragStart.y)
      ? [
          [dragStart.x + dragLead.w / 2, dragStart.y + dragLead.h / 2],
          [dragTo.x + dragLead.w / 2, dragTo.y + dragLead.h / 2],
        ]
      : null
  const shifted = useMemo(() => {
    const at = new Map(stepped)
    if (drag)
      for (const [id, from] of drag.from) at.set(id, { x: from.x + drag.dx, y: from.y + drag.dy })
    return at
  }, [drag, stepped])

  const overlay = (
    <>
      {frame && (
        <TableFrame
          x={frameCenter[0]}
          y={frameCenter[1]}
          cols={frame.cols}
          rows={frame.rows}
          map={scene}
          shown={board.shown(insets)}
          state={frameDrag ? 'drag' : frameWaiting ? 'wait' : null}
          squarePx={U * board.view.z}
        />
      )}
      {(tool === 'measure' || measure.length > 0) && <MeasureTape points={measurePoints} />}
      {stroke && (
        <polyline
          points={stroke.map(([x, y]) => `${x},${y}`).join(' ')}
          className={`tt-fog-stroke is-${fog.mode}`}
          strokeWidth={fog.radius * 2}
        />
      )}
      {box && (
        <rect
          x={Math.min(box[0][0], box[1][0])}
          y={Math.min(box[0][1], box[1][1])}
          width={Math.abs(box[1][0] - box[0][0])}
          height={Math.abs(box[1][1] - box[0][1])}
          className={`tt-fog-box is-${fog.mode}`}
        />
      )}
      {ghost && (
        <g aria-hidden="true">
          <rect
            x={ghost.x}
            y={ghost.y}
            width={ghost.w}
            height={ghost.h}
            className="tt-ghost-halo"
            vectorEffect="non-scaling-stroke"
          />
          <rect
            x={ghost.x}
            y={ghost.y}
            width={ghost.w}
            height={ghost.h}
            className="tt-ghost-mark"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
      {marquee && (
        <rect
          className="tt-marquee"
          x={Math.min(marquee[0][0], marquee[1][0])}
          y={Math.min(marquee[0][1], marquee[1][1])}
          width={Math.abs(marquee[1][0] - marquee[0][0])}
          height={Math.abs(marquee[1][1] - marquee[0][1])}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {placing &&
        (scene.rooms ?? [])
          .filter((room) => room.id === hoverRoom)
          .flatMap((room) =>
            room.rects.map(([x, y, w, h], i) => (
              <rect
                key={`${room.id}-${i}`}
                className="tt-room-aim"
                x={x}
                y={y}
                width={w}
                height={h}
              />
            )),
          )}
      {dragLead && dragTo && (
        <>
          <rect
            className={`tt-drop ${dragOff ? 'is-off' : ''}`}
            x={dragTo.x}
            y={dragTo.y}
            width={dragLead.w}
            height={dragLead.h}
            vectorEffect="non-scaling-stroke"
          />
          {dragLead.kind === 'token' && dragFar && (
            <MeasureTape points={dragFar} plateScale={Math.min(3, 0.55 / board.view.z)} />
          )}
        </>
      )}
      <PingRipple ping={live.ping} />
      {cursor && (
        <rect
          className="tt-cursor-halo"
          x={cursor[0] + 0.04}
          y={cursor[1] + 0.04}
          width={0.92}
          height={0.92}
          rx={0.08}
        />
      )}
      {cursor && (
        <rect
          className="tt-cursor"
          x={cursor[0] + 0.04}
          y={cursor[1] + 0.04}
          width={0.92}
          height={0.92}
          rx={0.08}
        />
      )}
    </>
  )

  const movingItem = moving ? items.find((i) => i.id === moving) : null
  const strip = (() => {
    if (frameWaiting)
      return (
        <>
          <span className="tt-readout-hint">{t('tabletop.frame.waitingHint')}</span>
          <button
            type="button"
            className="tt-text-action"
            onClick={() => {
              setFrameWaiting(false)
              say(t('tabletop.frame.cancelled'))
              focusBoard()
            }}
          >
            {t('tabletop.cancel')}
          </button>
        </>
      )
    if (placing)
      return (
        <>
          <span className="tt-readout-hint">
            {t(scene.rooms?.length ? 'tabletop.place.room' : 'tabletop.place.square', {
              who: placing.label,
            })}
          </span>
          <button
            type="button"
            className="tt-text-action"
            onClick={() => {
              setPlacing(null)
              setHoverRoom(null)
              focusBoard()
            }}
          >
            {t('tabletop.cancel')}
          </button>
        </>
      )
    if (movingItem)
      return (
        <>
          <span className="tt-readout-hint">
            {t('tabletop.move.hint', { name: nameOf(movingItem) })}
          </span>
          <button type="button" className="tt-text-action" onClick={() => setMoving(null)}>
            {t('tabletop.move.cancel')}
          </button>
        </>
      )
    if (several)
      return (
        <>
          <span className="tt-readout-hint">
            {t(mode === 'play' ? 'tabletop.group.hintPlay' : 'tabletop.group.hint')}
          </span>
          <button type="button" className="tt-text-action" onClick={stopSeveral}>
            {t('tabletop.group.done')}
          </button>
        </>
      )
    switch (tool) {
      case 'measure':
        return (
          <MeasureReadout
            points={measurePoints}
            snap={snap}
            onSnap={setSnap}
            shared={share}
            onShare={(value) => {
              setShare(value)
              if (!value) live_({ kind: 'live', patch: { measure: null } })
              else if (measure.length > 1)
                live_({
                  kind: 'live',
                  patch: { measure: { points: measure.slice(0, 16) as [number, number][] } },
                })
            }}
            onClear={() => {
              setMeasure([])
              if (share) live_({ kind: 'live', patch: { measure: null } })
            }}
          />
        )
      case 'area':
        return <AreaOptions value={area} onChange={setArea} />
      case 'fog':
        return (
          <FogOptions
            value={fog}
            onChange={setFog}
            enabled={scene.fog_enabled}
            onEnable={(value) =>
              run({
                kind: 'saveScene',
                sceneId: scene.id,
                fields: { fog_enabled: value },
                revision: scene.revision,
              })
            }
            onReset={(to) =>
              run(
                { kind: 'fog', sceneId: scene.id, op: { reset: to } },
                t(
                  to === 'hidden' ? 'tabletop.announce.fogHidden' : 'tabletop.announce.fogRevealed',
                ),
              )
            }
          />
        )
      case 'prop':
        return propDef ? (
          <span
            className="tt-prop-strip"
            role="group"
            aria-label={t('tabletop.props.placingGroup', {
              name: t(`tabletop.prop.${propDef.id}` as never),
            })}
          >
            <span className="tt-placebar-prop">
              <PropIcon
                prop={propDef.id}
                w={propDef.w}
                h={propDef.h}
                size={36}
                painted={paintedScene(scene)}
              />
              <span>{t(`tabletop.prop.${propDef.id}` as never)}</span>
            </span>
            <span className="tt-angle" role="group" aria-label={t('tabletop.props.turn')}>
              <button
                type="button"
                className="tt-icon-button"
                aria-label={t('tabletop.props.turnLeft')}
                aria-keyshortcuts="Shift+R"
                onClick={() => turnProp(-90)}
              >
                <RotateCcw size={18} aria-hidden="true" />
              </button>
              <span className="tt-angle-value">
                {t('tabletop.area.degrees', { value: propTurn })}
              </span>
              <button
                type="button"
                className="tt-icon-button"
                aria-label={t('tabletop.props.turnRight')}
                aria-keyshortcuts="R"
                onClick={() => turnProp(90)}
              >
                <RotateCw size={18} aria-hidden="true" />
              </button>
            </span>
            {versions > 1 && (
              <button
                type="button"
                className="tt-text-action"
                onClick={() => {
                  const id = nextPropId(propId, false)
                  setPropId(id)
                  say(t('tabletop.props.versionOf', { n: versionOf(id) + 1, count: versions }))
                }}
              >
                <Shuffle size={16} aria-hidden="true" />
                {t('tabletop.props.version')}
              </button>
            )}
            <button
              type="button"
              className="tt-text-action"
              onClick={() => {
                setPanel('props')
                requestAnimationFrame(() => document.getElementById('tt-props-search')?.focus())
              }}
            >
              {t('tabletop.props.change')}
            </button>
            <span className="tt-readout-hint">
              {t(coarse ? 'tabletop.props.keysTouch' : 'tabletop.props.keys')}
            </span>
            <button
              type="button"
              className="tt-text-action tt-prop-done"
              onClick={() => {
                setTool('select')
                focusBoard()
              }}
            >
              {t('tabletop.props.done')}
            </button>
          </span>
        ) : (
          <span className="tt-readout-hint">{t('tabletop.props.choose')}</span>
        )
      default:
        return <span className="tt-readout-hint">{t(`tabletop.hint.${tool}`)}</span>
    }
  })()

  /** The side waits for the room the DM points at; the panel makes way for the map. */
  const askPlace = (tokens: ItemPatch[], spread: boolean, label: string) => {
    setToolState('select')
    setMoving(null)
    setSelectedId(null)
    setPlacing({ tokens, spread, label })
    setPanel(null)
    say(t(scene.rooms?.length ? 'tabletop.place.room' : 'tabletop.place.square', { who: label }))
    setTimeout(() => {
      focusBoard()
      // The cursor waits where they can stand: for the keyboard, one Enter is enough.
      const [x, y] = entrancePoint(scene, items)
      if (!cursor || !isFloor(scene, ...cursor)) setCursor([Math.floor(x), Math.floor(y)])
    }, 250)
  }

  /** Lining the grid up shows at once and is saved once, when the keys stop (RYT-280). */
  const align = (offset: { offset_x?: number; offset_y?: number }) => {
    const next = { ...aligned, ...offset }
    setAligned(next)
    window.clearTimeout(alignTimer.current)
    alignTimer.current = window.setTimeout(() => {
      const { scene: now } = latest.current.view
      action.mutate(
        { kind: 'saveScene', sceneId: now.id, fields: next, revision: now.revision },
        {
          onError: (error) => fail(++attempts.current, error, () => align({})),
          // Newer steps keep their place until their own turn to be saved.
          onSettled: () => setAligned((at) => (at === next ? null : at)),
        },
      )
    }, 500)
  }

  const panelBody: Record<Panel, ReactNode> = {
    tokens: (
      <TokensPanel
        campaignId={campaignId}
        items={items}
        fightId={encounter?.id ?? null}
        onPlace={askPlace}
      />
    ),
    props: (
      <PropsPanel
        chosen={propChoice}
        painted={paintedScene(scene)}
        onChoose={(prop) => {
          setPropChoice(prop)
          setPropId(crypto.randomUUID())
          setToolState('prop')
          setFrameWaiting(false)
          if (phone) {
            // The sheet closes: focus goes to the board, where the preview waits.
            setPanel(null)
            setTimeout(() => focusBoard(), 250)
          }
        }}
      />
    ),
    story: <StoryPanel campaignId={campaignId} live={live} />,
    audio: (
      <AudioPanel
        campaignId={campaignId}
        live={live}
        listenHere={listenHere}
        onListenHere={setListenHere}
        engine={engine}
      />
    ),
    scene: (
      <ScenePanel
        campaignId={campaignId}
        scene={aligned ? { ...scene, ...aligned } : scene}
        onDeleted={onLeave}
        onAlign={align}
      />
    ),
  }

  const creature = selected?.kind === 'token' ? combatantOf(selected, byId) : undefined
  // Its card needs the fight it is in; a creature of another one opens as a plain token.
  const fighting =
    creature && encounter && fight?.combatants.some((c) => c.id === creature.id) ? creature : null
  const card = fighting && !detail ? fighting : null
  const inspector = selected && !card && (
    <>
      {fighting && fight?.encounter && (
        <MapCombatantDetail
          combatant={fighting}
          state={{ ...fight, encounter: fight.encounter }}
          run={fightRun}
          pending={runner.pending}
        />
      )}
      <Inspector
        item={selected}
        scene={scene}
        items={items}
        cards={cards}
        combatant={creature}
        busy={action.isPending}
        onPatch={(patch) => put([patch])}
        onDelete={() => removeItem(selected)}
        onMove={() => startMove(selected)}
        onClose={closeInspector}
        onFire={(reset) => fireEvent(selected, reset)}
        onCenterTable={() => moveFrame([selected.x + selected.w / 2, selected.y + selected.h / 2])}
      />
    </>
  )

  const side = inspector || (panel ? panelBody[panel] : null)
  const hide = (list: readonly Item[], hidden: boolean) =>
    put(
      list.map(({ id }) => ({ id, hidden })),
      list.length > 1
        ? t(hidden ? 'tabletop.group.hidden' : 'tabletop.group.shown', { count: list.length })
        : t(hidden ? 'tabletop.undo.hid' : 'tabletop.undo.showed', {
            name: list[0] ? nameOf(list[0]) : '',
          }),
      true,
    )
  const inFight = (list: readonly Item[]) =>
    list.flatMap((item) => {
      const c = item.kind === 'token' ? combatantOf(item, byId) : undefined
      return c && fight?.combatants.some((x) => x.id === c.id) && c.kind !== 'lair' && !c.defeated
        ? [c]
        : []
    })
  const canHit = Boolean(encounter && isLive(encounter.status))
  const findOnMap = (c: Combatant, byKey = false) => {
    const item = items.find((i) => i.kind === 'token' && combatantOf(i, byId)?.id === c.id)
    if (!item) return tell(t('tabletop.fight.notOnMap', { name: c.name }))
    setSelectedId(item.id)
    board.reveal(item.x, item.y, item.w, item.h)
    if (byKey) focusWhenReady('.map-card-name')
  }
  // The card stands beside its token, on the side with room; a phone keeps it over its bar.
  const cardAt = (() => {
    if (!card || !selected || phone || low) return undefined
    const box = board.box()
    if (!box) return undefined
    const { x, y, z } = board.view
    const at = shifted.get(selected.id) ?? selected
    const right = x + (at.x + selected.w) * U * z + 18
    const left = x + at.x * U * z - 18 - cardWidth
    const place = right + cardWidth <= box.width - 12 || left < 100 ? right : left
    return {
      left: clamp(place, 100, Math.max(100, box.width - cardWidth - 12)),
      top: clamp(
        y + at.y * U * z - 24,
        plates.top,
        Math.max(plates.top, box.height - plates.bottom - cardHeight),
      ),
    }
  })()

  const cardPlate = card && encounter && (
    <div className="tt-card-plate tt-float dark-ground" ref={cardRef} style={cardAt}>
      <MapCombatCard
        key={card.id}
        combatant={card}
        encounter={encounter}
        run={fightRun}
        pending={runner.pending}
        busyHiding={action.isPending || runner.pending}
        onApplied={onHit}
        onHide={(hidden) =>
          void fightRun({ kind: 'update', combatantId: card.id, patch: { hidden } })
        }
        onDetail={() => {
          setDetail(true)
          focusWhenReady('.combat-detail-name')
        }}
        onClose={closeInspector}
      />
    </div>
  )

  const putOnTable = !onTable && (
    <Button
      variant={encounter && encounter.status !== 'active' ? 'default' : undefined}
      leftSection={<Monitor size={18} aria-hidden="true" />}
      onClick={() =>
        run(
          {
            kind: 'live',
            patch: { scene_id: scene.id, view_x: frameCenter[0], view_y: frameCenter[1] },
          },
          t('tabletop.undo.onTable', { name: scene.name }),
          () => setMode('play'),
          true,
        )
      }
      loading={action.isPending && action.variables?.kind === 'live'}
    >
      {phone ? t('tabletop.putOnTableShort') : t('tabletop.putOnTable')}
    </Button>
  )

  const screenKeys = (
    <div ref={tabRow} className="key-strip tt-screen-keys">
      <TableMenu
        canCenter={Boolean(frame)}
        onCenter={() =>
          moveFrame(
            keyboardCursor.current && cursor ? [cursor[0] + 0.5, cursor[1] + 0.5] : board.center(),
          )
        }
        follow={follow}
        onFollow={(on) => {
          setFollow(on)
          try {
            localStorage.setItem(followKey, on ? 'on' : 'off')
          } catch {
            // Kept for this visit only.
          }
        }}
      />
      <TableProjectionButton campaignId={campaignId} bare />
      <CheatSheetTrigger />
    </div>
  )

  const toolKit = (
    <ToolKit
      tool={tool}
      onChange={setTool}
      variant={phone ? (encounter ? 'key' : 'tray') : 'rail'}
      mode={mode}
    >
      {(phone || mode === 'play') && (
        <>
          <Menu.Divider />
          {panels.map(({ key, icon: Icon }) => (
            <Menu.Item
              key={key}
              leftSection={<Icon size={18} aria-hidden="true" />}
              onClick={() => {
                setSelectedId(null)
                setPanel(key)
              }}
            >
              {t(`tabletop.panel.${key}`)}
            </Menu.Item>
          ))}
        </>
      )}
      <Menu.Divider />
      <Menu.CheckboxItem
        rightSection={<BoxSelect size={18} aria-hidden="true" />}
        checked={several}
        closeMenuOnClick
        onChange={() => {
          setTool('select')
          setPanel(null)
          setSeveral(!several)
        }}
      >
        {t('tabletop.group.start')}
      </Menu.CheckboxItem>
    </ToolKit>
  )

  return (
    <div
      ref={root}
      className={[
        'tt-editor',
        phone ? 'is-phone' : 'is-wide',
        plates.row ? '' : 'is-short',
        low || phone ? 'is-low' : '',
        roomForAll || phone ? '' : 'is-tight',
        flat ? 'is-flat' : '',
      ].join(' ')}
      data-card={cardPlate ? '' : undefined}
      data-fight={encounter ? '' : undefined}
      data-side={side && !phone ? '' : undefined}
    >
      <div className="tt-top" ref={topRef}>
        <header className="tt-head tt-float dark-ground">
          <Link
            to="..?scenes"
            relative="path"
            className="tt-back"
            aria-label={t('tabletop.backToLibrary')}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
          <div className="tt-head-words">
            <h1 className="tt-title" tabIndex={-1}>
              {scene.name}
            </h1>
            {onTable && <span className="tt-on-table">{t('tabletop.onTable')}</span>}
          </div>
          <div className="tt-head-note">
            <NoteSlot place="head" />
          </div>
        </header>
        {fight && encounter && (
          <div className="tt-order-plate tt-float dark-ground">
            <MapOrder
              combatants={fight.combatants}
              selectedId={creature?.id ?? null}
              onPick={findOnMap}
            />
          </div>
        )}
        <div className="tt-top-end dark-ground">
          {!phone && !low && putOnTable}
          <MapMode
            mode={mode}
            onChange={(next) => {
              setMode(next)
              setSelectedId(null)
              if (next === 'play') setPanel(null)
              else if (roomy) setPanel('tokens')
            }}
          />
          {!phone && screenKeys}
        </div>
      </div>
      <div className="tt-stage">
        {!phone && <div className="tt-side-tools dark-ground">{toolKit}</div>}
        <div className="tt-board-frame">
          <div
            className={`tt-viewport tool-${tool} ${moving || frameWaiting || placing ? 'is-moving' : ''}`}
            {...board.bind}
            tabIndex={0}
            role="application"
            aria-label={t('tabletop.board', { name: scene.name })}
            aria-describedby="tt-board-help"
            onKeyDown={onBoardKeyDown}
            onContextMenu={(event) => {
              // The browser's own menu has nothing for a map.
              event.preventDefault()
              const id = (event.target as Element).closest('[data-item]')?.getAttribute('data-item')
              const item = items.find((i) => i.id === id)
              if (item) setMenu({ item, x: event.clientX, y: event.clientY })
            }}
            onPointerDownCapture={() => {
              keyboardCursor.current = false
            }}
            onFocus={(event) => {
              if (event.target !== event.currentTarget) return
              setCursor((c) => c ?? cursorStart())
              // With a prop chosen, the preview waits on the cursor's square.
              if (tool === 'prop' && !ghostAt) {
                const here = cursor ?? cursorStart()
                setGhostAt([here[0] + 0.5, here[1] + 0.5])
              }
            }}
          >
            <div
              className="tt-world-wrap"
              data-names={U * board.view.z < 26 ? 'few' : undefined}
              style={
                {
                  transform: `translate(${board.view.x}px, ${board.view.y}px) scale(${board.view.z})`,
                  '--tt-z': board.view.z,
                } as CSSProperties
              }
            >
              <Board
                scene={aligned ? { ...scene, ...aligned } : scene}
                items={items}
                mode="dm"
                combatants={byId}
                selectedIds={picked}
                drag={shifted.size ? shifted : null}
                fixedProps={mode === 'play'}
                underlay={
                  areaPlacement && <AreaDrawing placement={areaPlacement} scene={scene} preview />
                }
                overlay={overlay}
                ghost={ghost}
                onItemPointerDown={onItemPointerDown}
                onItemKeyDown={onItemKeyDown}
                onItemActivate={activate}
                showPassages={
                  tool === 'fog' ||
                  Boolean(placing) ||
                  selected?.kind === 'event' ||
                  selected?.kind === 'door'
                }
                onItemFocus={(item) =>
                  item.kind === 'door' || item.kind === 'area'
                    ? board.reveal(item.x - 0.5, item.y - 0.5)
                    : board.reveal(item.x, item.y, item.w, item.h)
                }
              />
            </div>
          </div>
        </div>
        <p id="tt-board-help" className="visually-hidden">
          {t('tabletop.boardHelp')}
        </p>
      </div>
      <div className="tt-under-head">
        {(phone || low) && putOnTable}
        {(tool !== 'select' || movingItem || placing || frameWaiting || several) && (
          <div className="tt-float dark-ground tt-strip-plate">
            <OptionStrip
              label={t('tabletop.strip', { tool: t(`tabletop.tool.${tool}`) })}
              shapes={tool === 'area' && !movingItem && !placing && !frameWaiting}
            >
              {strip}
            </OptionStrip>
          </div>
        )}
        {stale && (
          <p className="tt-float dark-ground tt-stale" role="status">
            {t('tabletop.stale')}
          </p>
        )}
        <RunnerError
          error={runner.error}
          trigger={runner.trigger}
          onClose={runner.clear}
          outside={
            runner.error && (
              <div className="tt-banner tt-float dark-ground is-failure" role="alert">
                <p>{t(`combat.error.${runner.error}`)}</p>
                <button
                  type="button"
                  className="tt-icon-button"
                  onClick={() => {
                    runner.clear()
                    focusBoard()
                  }}
                  aria-label={t('tabletop.failure.dismiss')}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            )
          }
        />
        {failure ? (
          <div className="tt-banner tt-float dark-ground is-failure" role="alert">
            <p>{failure.message}</p>
            {failure.retry && (
              <button
                type="button"
                className="tt-text-action"
                onClick={() => {
                  failure.retry?.()
                  focusBoard()
                }}
              >
                {t('tabletop.failure.retry')}
              </button>
            )}
            <button
              type="button"
              className="tt-icon-button"
              onClick={() => {
                setFailure(null)
                focusBoard()
              }}
              aria-label={t('tabletop.failure.dismiss')}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
          notice && (
            // Said already by the live region below: this is for the eyes.
            <div className="tt-banner tt-float dark-ground">
              <p>{notice.message}</p>
              {notice.answer && (
                <button
                  type="button"
                  className="tt-text-action"
                  onClick={() => {
                    notice.answer!.act()
                    focusBoard()
                  }}
                >
                  {notice.answer.label}
                </button>
              )}
              {notice.undoable && undo.last && (
                <button
                  type="button"
                  className="tt-text-action"
                  onClick={() => {
                    void undoLast.current()
                    focusBoard()
                  }}
                >
                  {t('tabletop.undo')}
                </button>
              )}
            </div>
          )
        )}
      </div>
      {!phone && !low && cardPlate}
      <div className="tt-bottom" ref={bottomRef}>
        <MapCorner
          keys={phone ? screenKeys : undefined}
          last={undo.last}
          onUndo={() => void undoLast.current()}
          onIn={() => board.zoomAt(1.25)}
          onOut={() => board.zoomAt(0.8)}
          onFit={board.fit}
        />
        {(phone || low) && cardPlate}
        {tool === 'area' && !areaPlacement && (
          <p className="tt-placebar tt-float dark-ground is-hint">
            {t(area.shape === 'emanation' ? 'tabletop.area.hintEmanation' : 'tabletop.area.hint')}
          </p>
        )}
        {tool === 'area' && areaPlacement && areaAt && (
          <div
            className="tt-placebar tt-float dark-ground"
            role="group"
            aria-label={t('tabletop.area.placing', { shape: t(`tabletop.area.${area.shape}`) })}
          >
            <CaughtList items={caught} compact />
            {(area.shape === 'cone' || area.shape === 'line' || area.shape === 'cube') && (
              <span className="tt-angle" role="group" aria-label={t('tabletop.area.angle')}>
                <button
                  type="button"
                  className="tt-icon-button"
                  aria-label={t('tabletop.area.turnLeft')}
                  onClick={() => setAreaAt({ ...areaAt, angle: (areaAt.angle + 345) % 360 })}
                >
                  <RotateCcw size={18} aria-hidden="true" />
                </button>
                <span className="tt-angle-value">
                  {t('tabletop.area.degrees', { value: areaAt.angle })}
                </span>
                <button
                  type="button"
                  className="tt-icon-button"
                  aria-label={t('tabletop.area.turnRight')}
                  onClick={() => setAreaAt({ ...areaAt, angle: (areaAt.angle + 15) % 360 })}
                >
                  <RotateCw size={18} aria-hidden="true" />
                </button>
              </span>
            )}
            <span className="tt-placebar-actions">
              <button type="button" className="tt-text-action" onClick={() => setAreaAt(null)}>
                {t('tabletop.area.clear')}
              </button>
              <Button
                variant="default"
                onClick={() => {
                  put(
                    [
                      {
                        kind: 'area',
                        x: Number(areaPlacement.x.toFixed(3)),
                        y: Number(areaPlacement.y.toFixed(3)),
                        w: areaPlacement.w ?? 1,
                        h: areaPlacement.h ?? 1,
                        label: area.label || t(`tabletop.area.${area.shape}`),
                        data: { ...areaPlacement.data, angle: areaPlacement.data.angle },
                      },
                    ],
                    t('tabletop.announce.area'),
                  )
                  setAreaAt(null)
                }}
              >
                {t('tabletop.area.keep')}
              </Button>
              {canHit && (
                <Button
                  disabled={!inFight(caught).length}
                  onClick={() => setHitting(inFight(caught))}
                >
                  {t('tabletop.area.hit')}
                </Button>
              )}
            </span>
          </div>
        )}
        {group.length > 0 && (
          <div
            className="tt-placebar is-group tt-float dark-ground"
            role="group"
            aria-label={t('tabletop.group.count', { count: group.length })}
          >
            <p className="tt-caught-title">{t('tabletop.group.count', { count: group.length })}</p>
            <div className="key-strip" ref={tabRow}>
              {canHit && inFight(group).length > 0 && (
                <button type="button" onClick={() => setHitting(inFight(group))}>
                  {t('sheet.damage')}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  hide(
                    group.filter((i) => i.kind === 'token' || i.kind === 'prop'),
                    group.some((i) => !i.hidden),
                  )
                }
              >
                {t(group.some((i) => !i.hidden) ? 'tabletop.fight.hide' : 'tabletop.fight.show')}
              </button>
              {group.some(canCopy) && (
                <button type="button" onClick={() => copyItems(group)}>
                  {t('tabletop.group.copy')}
                </button>
              )}
              <button type="button" onClick={() => removeItems(group)}>
                {t('tabletop.group.remove')}
              </button>
            </div>
            <button
              type="button"
              className="tt-icon-button"
              aria-label={t('tabletop.inspector.close')}
              onClick={stopSeveral}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="tt-bottom-row">
          {phone && <div className="dark-ground tt-phone-tools">{toolKit}</div>}
          {fight && encounter && (
            <div className="tt-turn-plate tt-float dark-ground">
              <MapTurnBar
                encounter={encounter}
                combatants={fight.combatants}
                run={fightRun}
                pending={runner.pending}
                onShowActive={(c) => findOnMap(c)}
              />
            </div>
          )}
        </div>
      </div>
      {!phone && (mode === 'prepare' || side) && (
        <aside className="tt-dock dark-ground" aria-label={t('tabletop.dock')}>
          {mode === 'prepare' && (
            <div
              ref={tabRow}
              className="tt-tabs key-strip"
              role="group"
              aria-label={t('tabletop.panels')}
            >
              {panels.map(({ key, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  aria-expanded={!inspector && panel === key}
                  aria-controls="tt-sheet"
                  className="tt-tab"
                  onClick={() => {
                    setSelectedId(null)
                    setPanel(panel === key && !inspector ? null : key)
                  }}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{t(`tabletop.panel.${key}`)}</span>
                </button>
              ))}
            </div>
          )}
          {side && (
            <div
              id="tt-sheet"
              className="tt-sheet"
              role={inspector ? undefined : 'region'}
              aria-label={!inspector && panel ? t(`tabletop.panel.${panel}`) : undefined}
            >
              {inspector && fighting && (
                <div className="tt-sheet-head is-pinned">
                  <button
                    type="button"
                    className="tt-text-action tt-sheet-back"
                    onClick={() => {
                      setDetail(false)
                      focusWhenReady('.map-card-name')
                    }}
                  >
                    <ArrowLeft size={18} aria-hidden="true" />
                    {t('tabletop.fight.backToCard')}
                  </button>
                  <button
                    type="button"
                    className="tt-icon-button"
                    aria-label={t('tabletop.close')}
                    onClick={closeInspector}
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
              )}
              {!inspector && panel && (
                <div className="tt-sheet-head">
                  <h2 className="tt-sheet-title">{t(`tabletop.panel.${panel}`)}</h2>
                  <button
                    type="button"
                    className="tt-icon-button"
                    aria-label={t('tabletop.close')}
                    onClick={() => {
                      setPanel(null)
                      focusBoard()
                    }}
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
              )}
              {side}
            </div>
          )}
        </aside>
      )}
      {phone && (
        <Drawer
          closeButtonProps={{ 'aria-label': t('tabletop.close'), size: 44 }}
          opened={Boolean(side)}
          onClose={() => {
            setSelectedId(null)
            setPanel(null)
            // What opened it may be gone with the card.
            focusWhenReady('.tt-viewport')
          }}
          position="bottom"
          size={flat ? '92dvh' : '75dvh'}
          title={
            inspector ? t('tabletop.inspector.title') : panel ? t(`tabletop.panel.${panel}`) : ''
          }
          classNames={{ content: 'tt-drawer' }}
        >
          {side}
        </Drawer>
      )}
      {menu && (
        <ItemMenu
          at={menu}
          name={nameOf(menu.item)}
          canCopy={canCopy(menu.item)}
          onClose={() => {
            setMenu(null)
            focusBoard()
          }}
          onOpen={() => {
            setSelectedId(menu.item.id)
            if (menu.item.kind === 'token') setDetail(true)
          }}
          onDoor={(state, secret, reveal) => setDoor(menu.item, state, secret, reveal)}
          onHide={(hidden) => hide([menu.item], hidden)}
          onLock={(locked) =>
            put(
              [{ id: menu.item.id, locked }],
              t(locked ? 'tabletop.undo.locked' : 'tabletop.undo.freed', {
                name: nameOf(menu.item),
              }),
              true,
            )
          }
          onMove={() => startMove(menu.item)}
          onCopy={() => copyItems([menu.item])}
          onCenter={() => moveFrame([menu.item.x + menu.item.w / 2, menu.item.y + menu.item.h / 2])}
          onRemove={() => removeItem(menu.item)}
        />
      )}
      {hitting && encounter && canHit && (
        <MapAmount
          targets={hitting}
          encounterId={encounter.id}
          run={fightRun}
          pending={runner.pending}
          onApplied={onHit}
          onClose={() => setHitting(null)}
        />
      )}
      <div className="visually-hidden" aria-live="polite" role="status">
        {announce}
      </div>
    </div>
  )
}
