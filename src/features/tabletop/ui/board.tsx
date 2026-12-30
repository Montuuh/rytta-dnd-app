import { usePackImagePath } from '@/shared/ui/pack-images-context'
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { EyeOff, Lock } from 'lucide-react'
import { useAuth } from '@/features/auth'
import { creatureArtUrl } from '@/features/bestiary'
import { CombatantTube, healthBand, Token, type Combatant, type HpBand } from '@/features/combat'
import { useCampaign } from '@/features/campaigns'
import { useClassEmblemOf } from '@/features/characters'
import { useCampaignPortraits } from '@/features/inventory'
import { mediaQuery } from '../api'
import { combatantOf } from './combatant-of'
import { cellMaskPath } from '../domain/visibility'
import { hasTokenBelow, plateMeetsAnother, splitTrailingNumber } from '../domain/token-name'
import {
  areaCells,
  areaPath,
  circlePath,
  doorSits,
  stillHidden,
  stillRevealed,
} from '../domain/geometry'
import {
  isPassage,
  roomNumbers,
  type Fog,
  type FogOp,
  type Item,
  type ItemOf,
  type Miniatures,
  type Scene,
} from '../domain/model'
import { InkFilter, PropDrawing } from './prop-art'
import { decodePictures, drawnSprite, picturesReady, propSprite, variantOf } from './sprites'
import { effectArt, type EffectArt } from './map-art'
import { DoorLeaf } from './door-leaf'
import { doorJambOf, doorLeafOf, doorUrl, effectUrl } from './materials'
import { mistSquares, mistTile } from './mist'
import {
  damageColors,
  groundColors,
  hasDrawing,
  paintedScene,
  tokenColorValues,
  U,
} from './palette'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { SkullGlyph } from '@/shared/ui/glyphs/drawings/skull'

export type BoardMode = 'dm' | 'table' | 'player'

export interface TokenLink {
  combatant: Combatant
}

/** Where items being dragged stand until they are dropped, by id. */
export type DragOverride = ReadonlyMap<string, { x: number; y: number }>

interface BoardProps {
  scene: Scene
  items: readonly Item[]
  mode: BoardMode
  /**
   * Combatants by id, from the combat projection (active turn, health, art). The DM's map also finds a
   * character's combatant under `character:<id>`, for tokens placed before the fight.
   */
  combatants?: ReadonlyMap<string, Combatant>
  selectedIds?: ReadonlySet<string>
  /** RYT-281: while the DM plays, furniture is ground: nothing on it asks to be dragged. */
  fixedProps?: boolean
  /** RYT-281: which tokens stand on the table as miniatures (the table draws only their base). */
  minis?: Miniatures
  drag?: DragOverride | null
  /** Overlays above everything (measure, ping, previews, the table frame), in squares. */
  overlay?: ReactNode
  /** Overlays under tokens (area previews). */
  underlay?: ReactNode
  onItemPointerDown?: (item: Item, event: PointerEvent) => void
  onItemKeyDown?: (item: Item, event: KeyboardEvent) => void
  onItemActivate?: (item: Item) => void
  /** Keyboard focus reached an item: the editor brings it into view. */
  onItemFocus?: (item: Item) => void
  /** Passage keys (P1, P2…) while the DM picks what fog, doors or events reveal. */
  showPassages?: boolean
  /** RYT-077: the prop the DM is about to place, drawn translucent where it would go. */
  ghost?: ItemOf<'prop'> | null
  /** The phone map (RYT-135): plates keep a trailing number and never cover the token below. */
  phone?: boolean
}

/**
 * The map world: one CSS pixel per world pixel (U per square); the parent scales it. Items are named
 * buttons but not Tab stops: the keyboard reaches them through the board's square cursor.
 */
export const Board = memo(function Board(props: BoardProps) {
  const { scene, mode } = props
  // RYT-074: character tokens outside combat show the character's portrait.
  const campaign = useCampaign()
  const portraits = useCampaignPortraits(campaign.id)
  const painted = paintedScene(scene)
  // On an uploaded map the picture already shows its doors: Rytta only marks them for the DM.
  const marker = scene.map_kind === 'upload'
  const width = scene.cols * U
  const height = scene.rows * U
  const shown =
    mode === 'dm'
      ? props.items
      : props.items.filter(
          (i) =>
            !i.hidden &&
            i.kind !== 'note' &&
            i.kind !== 'event' &&
            !(i.kind === 'door' && i.data.secret),
        )
  const items = shown.map((item) => {
    const at = props.drag?.get(item.id)
    return at ? { ...item, ...at } : item
  })
  const chosen = (item: Item) => props.selectedIds?.has(item.id) ?? false
  const below = [
    ...items.filter((i) => i.kind === 'area' || i.kind === 'prop'),
    ...items.filter((i) => i.kind === 'door'),
  ]
  // RYT-284: every door of a painted map is the leaf of its place; Players get the theme in `setting`.
  const made = scene.recipe ?? scene.setting
  const place = {
    kind: scene.map_kind === 'generated' ? made?.kind : null,
    theme: made?.theme as string | null | undefined,
  }
  const leaf = painted && !marker ? doorUrl(doorLeafOf({ ...place, ground: scene.ground })) : null
  const art = usePropArt(painted, props.items, leaf)
  // Pictures of props without a line drawing are printed in ink on ink maps (RYT-068).
  const ink = `ink${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const tokens = items.filter((i): i is ItemOf<'token'> => i.kind === 'token')
  const pins = mode === 'dm' ? items.filter((i) => i.kind === 'note' || i.kind === 'event') : []
  return (
    <div
      className="tt-world"
      style={{ width, height }}
      data-mode={mode}
      data-fixed={props.fixedProps || undefined}
      onFocus={
        props.onItemFocus
          ? (event) => {
              const id = (event.target as Element).closest('[data-item]')?.getAttribute('data-item')
              const item = id ? props.items.find((i) => i.id === id) : undefined
              if (item) props.onItemFocus!(item)
            }
          : undefined
      }
    >
      <MapLayer scene={scene} mode={mode} />
      <svg
        className="tt-layer"
        viewBox={`0 0 ${scene.cols} ${scene.rows}`}
        width={width}
        height={height}
        aria-hidden={mode !== 'dm' ? true : undefined}
      >
        {!painted && (
          <defs>
            <InkFilter id={ink} />
          </defs>
        )}
        {scene.grid_visible && <GridLines scene={scene} />}
        {props.underlay}
        {below.map((item) =>
          item.kind === 'area' ? (
            <AreaShape
              key={item.id}
              item={item}
              scene={scene}
              mode={mode}
              selected={chosen(item)}
              onPointerDown={props.onItemPointerDown}
              onKeyDown={props.onItemKeyDown}
              onActivate={props.onItemActivate}
            />
          ) : item.kind === 'prop' ? (
            <PropShape
              key={item.id}
              item={item}
              mode={mode}
              painted={painted}
              ink={painted ? undefined : ink}
              shown={art}
              selected={chosen(item)}
              onPointerDown={props.onItemPointerDown}
              onKeyDown={props.onItemKeyDown}
              onActivate={props.onItemActivate}
            />
          ) : item.kind === 'door' ? (
            <DoorShape
              key={item.id}
              item={item}
              mode={mode}
              painted={painted}
              leafUrl={leaf}
              jambs={doorJambOf(place)}
              shown={art}
              marker={marker}
              sits={mode === 'dm' ? doorSits(scene, item) : (item.data.sits ?? 0)}
              selected={chosen(item)}
              onPointerDown={props.onItemPointerDown}
              onKeyDown={props.onItemKeyDown}
              onActivate={props.onItemActivate}
            />
          ) : null,
        )}
        {props.ghost && (
          <g className="tt-prop-ghost" aria-hidden="true">
            <PropShape
              item={props.ghost}
              mode="table"
              painted={painted}
              ink={painted ? undefined : ink}
              shown
              selected={false}
            />
          </g>
        )}
      </svg>
      {tokens.map((item) => (
        <MapToken
          key={item.id}
          item={item}
          mode={mode}
          combatant={combatantOf(item, props.combatants)}
          mini={mode === 'table' ? (props.minis ?? 'none') : 'none'}
          portrait={item.character_id ? (portraits.get(item.character_id) ?? null) : null}
          selected={chosen(item)}
          dragging={props.drag?.has(item.id) ?? false}
          phone={props.phone}
          crowded={props.phone ? hasTokenBelow(item, tokens) : plateMeetsAnother(item, tokens)}
          onPointerDown={props.onItemPointerDown}
          onKeyDown={props.onItemKeyDown}
          onActivate={props.onItemActivate}
        />
      ))}
      {(scene.fog_enabled || scene.visibility?.vision) && (
        <FogLayer
          scene={scene}
          fog={scene.visibility?.vision ? { base: 'hidden', ops: [] } : scene.fog}
          revealed={
            scene.visibility?.vision || scene.visibility?.lighting ? scene.visibility.explored : []
          }
          opaque={mode !== 'dm'}
        />
      )}
      {scene.visibility?.lighting && <LightingLayer scene={scene} opaque={mode !== 'dm'} />}

      <svg
        className="tt-layer tt-top"
        viewBox={`0 0 ${scene.cols} ${scene.rows}`}
        width={width}
        height={height}
        aria-hidden={mode !== 'dm' ? true : undefined}
      >
        {/* Room keys sit above the fog so the DM reads them on any map. */}
        {mode === 'dm' && (
          <RoomNumbers scene={scene} items={props.items} passages={props.showPassages} />
        )}
        {mode === 'player' && scene.visibility?.lighting && (
          <g className="tt-own-token-outlines" fill="none" pointerEvents="none">
            {tokens
              .filter((item) => item.controllable)
              .map((item) => (
                <g
                  key={item.id}
                  transform={`translate(${item.x + item.w / 2} ${item.y + item.h / 2})`}
                >
                  <ellipse
                    rx={item.w * 0.46}
                    ry={item.h * 0.46}
                    stroke="#140f0b"
                    strokeWidth={0.16}
                  />
                  <ellipse
                    rx={item.w * 0.46}
                    ry={item.h * 0.46}
                    stroke="#f6c478"
                    strokeWidth={0.085}
                  />
                </g>
              ))}
          </g>
        )}
        {pins.map((item) => (
          <PinShape
            key={item.id}
            item={item as ItemOf<'note'> | ItemOf<'event'>}
            selected={chosen(item)}
            onPointerDown={props.onItemPointerDown}
            onKeyDown={props.onItemKeyDown}
            onActivate={props.onItemActivate}
          />
        ))}
        {props.overlay}
      </svg>
    </div>
  )
})

function MapLayer({ scene, mode }: { scene: Scene; mode: BoardMode }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const url = useQuery(mediaQuery(state.user?.id ?? 'anonymous', scene.map_path))
  const [broken, setBroken] = useState<string | null>(null)
  const ground = groundColors[scene.ground]
  if (scene.map_kind === 'blank' || !scene.map_path)
    return (
      <div className="tt-ground" style={{ background: ground.fill }} data-ground={scene.ground} />
    )
  const scale = U / scene.cell_px
  return (
    <div className="tt-ground" style={{ background: '#1b1712' }}>
      {(url.isError || (url.data && broken === url.data)) && (
        <p
          className="tt-map-failed"
          role={mode === 'dm' ? 'status' : undefined}
          style={{ fontSize: Math.max(20, (scene.cols * U) / 44) }}
        >
          {t('tabletop.map.failed')}
        </p>
      )}
      {url.data && broken !== url.data && (
        <img
          className="tt-map"
          src={url.data}
          alt=""
          draggable={false}
          onError={() => setBroken(url.data ?? null)}
          style={{
            left: -scene.offset_x * scale,
            top: -scene.offset_y * scale,
            width: (scene.map_width ?? scene.cols * scene.cell_px) * scale,
            height: (scene.map_height ?? scene.rows * scene.cell_px) * scale,
          }}
        />
      )}
    </div>
  )
}

function GridLines({ scene }: { scene: Scene }) {
  const lines: string[] = []
  for (let x = 1; x < scene.cols; x++) lines.push(`M ${x} 0 V ${scene.rows}`)
  for (let y = 1; y < scene.rows; y++) lines.push(`M 0 ${y} H ${scene.cols}`)
  const color =
    scene.map_kind === 'blank' ? groundColors[scene.ground].grid : 'rgba(20, 14, 8, 0.32)'
  return (
    <path
      d={lines.join(' ')}
      stroke={color}
      strokeWidth={1.25}
      vectorEffect="non-scaling-stroke"
      fill="none"
      className="tt-grid"
    />
  )
}

/**
 * Room keys: a plate in a corner of the room that holds no note, event or token (then props),
 * trying the corners in reading order and the centre last.
 */
function RoomNumbers({
  scene,
  items,
  passages,
}: {
  scene: Scene
  items: readonly Item[]
  passages?: boolean
}) {
  const { t } = useTranslation()
  const numbers = roomNumbers(scene.rooms ?? [])
  const rooms = (scene.rooms ?? []).filter((room) => passages || !isPassage(room.id))
  if (!rooms.length) return null
  const weight = new Map<string, number>()
  for (const item of items) {
    const cost =
      item.kind === 'note' || item.kind === 'event' || item.kind === 'token'
        ? 4
        : item.kind === 'prop'
          ? 1
          : 0
    if (!cost) continue
    for (let i = Math.floor(item.x); i < Math.ceil(item.x + item.w); i++)
      for (let j = Math.floor(item.y); j < Math.ceil(item.y + item.h); j++)
        weight.set(`${i}:${j}`, Math.max(weight.get(`${i}:${j}`) ?? 0, cost))
  }
  const covered = (cx: number, cy: number, plate: number) => {
    let sum = 0
    const j = Math.floor(cy)
    for (let i = Math.floor(cx - plate / 2); i <= Math.floor(cx + plate / 2 - 0.001); i++)
      sum += weight.get(`${i}:${j}`) ?? 0
    return sum
  }
  return (
    <g className="tt-room-numbers" aria-hidden="true">
      {rooms.map((room) => {
        const [x, y, w, h] = [...room.rects].sort((a, b) => b[2] * b[3] - a[2] * a[3])[0] ?? [
          0, 0, 0, 0,
        ]
        const number = numbers.get(room.id)!
        const label = number.passage
          ? t('tabletop.room.passageKey', { n: number.n })
          : String(number.n)
        const plate = 0.42 + label.length * 0.3
        const left = x + plate / 2 + 0.08
        const right = x + w - plate / 2 - 0.08
        const candidates: [number, number][] =
          w >= 2 && h >= 2
            ? [
                [left, y + 0.42],
                [right, y + 0.42],
                [left, y + h - 0.42],
                [right, y + h - 0.42],
                [x + w / 2, y + h / 2],
              ]
            : [
                [x + w / 2, y + h / 2],
                [x + Math.min(w, h) / 2, y + Math.min(w, h) / 2],
                [x + w - Math.min(w, h) / 2, y + h - Math.min(w, h) / 2],
              ]
        let [px, py] = candidates[0]!
        let best = Infinity
        for (const [cx, cy] of candidates) {
          const cost = covered(cx, cy, plate)
          if (cost < best) {
            best = cost
            ;[px, py] = [cx, cy]
          }
          if (cost === 0) break
        }
        return (
          <g
            key={room.id}
            className={number.passage ? 'is-passage' : undefined}
            transform={`translate(${px} ${py})`}
          >
            <rect x={-plate / 2} y={-0.34} width={plate} height={0.68} rx={0.16} />
            <text y={0.21} textAnchor="middle">
              {label}
            </text>
          </g>
        )
      })}
    </g>
  )
}

function AreaShape({
  item,
  scene,
  mode,
  selected,
  onPointerDown,
  onKeyDown,
  onActivate,
}: {
  item: ItemOf<'area'>
  scene: Scene
  mode: BoardMode
  selected: boolean
  onPointerDown?: BoardProps['onItemPointerDown']
  onKeyDown?: BoardProps['onItemKeyDown']
  onActivate?: BoardProps['onItemActivate']
}) {
  const { t } = useTranslation()
  const placement = { data: item.data, x: item.x, y: item.y, w: item.w, h: item.h }
  const color = damageColors[item.data.damage ?? 'force'] ?? damageColors.force
  const shape = t(`tabletop.area.${item.data.shape}`)
  const label = [
    t('tabletop.area.itemLabel', { name: item.label || shape, shape }),
    item.hidden ? t('tabletop.token.hidden') : '',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <g data-item={item.id}>
      <AreaDrawing
        placement={placement}
        scene={scene}
        selected={selected}
        dim={mode === 'dm' && item.hidden}
      />
      {/* The DM grabs a lasting area by its origin seal, so the ground inside still pans. */}
      {mode === 'dm' && (
        <g
          className="tt-area-handle"
          transform={`translate(${item.x} ${item.y})`}
          role="button"
          tabIndex={-1}
          aria-label={label}
          onPointerDown={onPointerDown ? (e) => onPointerDown(item, e) : undefined}
          onKeyDown={onKeyDown ? (e) => onKeyDown(item, e) : undefined}
          onClick={onActivate ? (e) => e.detail === 0 && onActivate(item) : undefined}
        >
          <circle className="tt-hit" r={0.45} fill="transparent" />
          <path
            d="M 0 -0.24 L 0.24 0 L 0 0.24 L -0.24 0 Z"
            fill={color}
            stroke="#140f0b"
            strokeWidth={0.05}
          />
        </g>
      )}
    </g>
  )
}

export function AreaDrawing({
  placement,
  scene,
  selected = false,
  dim = false,
  preview = false,
}: {
  placement: Parameters<typeof areaPath>[0]
  scene: Pick<Scene, 'cols' | 'rows'> &
    Partial<Pick<Scene, 'recipe' | 'look' | 'map_kind' | 'ground'>>
  selected?: boolean
  dim?: boolean
  preview?: boolean
}) {
  const damage = placement.data.damage ?? 'force'
  const color = damageColors[damage] ?? damageColors.force
  const cells = areaCells(placement, scene.cols, scene.rows)
  // RYT-068: on painted maps the damage's painted effect (a 4 × 4 square tile), translucent so
  // walls, doors and props stay readable under it; ink maps hatch the area in the damage colour.
  const fill = `fx${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const painted =
    scene.map_kind === undefined ||
    paintedScene(scene as Pick<Scene, 'recipe' | 'look' | 'map_kind' | 'ground'>)
  const effect = painted && damage in effectArt ? effectUrl(damage as EffectArt) : null
  const d = areaPath(placement)
  return (
    <g className={`tt-area ${preview ? 'is-preview' : ''}`} opacity={dim ? 0.45 : 1}>
      <defs>
        {effect ? (
          <pattern id={fill} patternUnits="userSpaceOnUse" width={4} height={4}>
            <image href={effect} width={4} height={4} preserveAspectRatio="none" />
          </pattern>
        ) : (
          <pattern
            id={fill}
            patternUnits="userSpaceOnUse"
            width={0.35}
            height={0.35}
            patternTransform="rotate(45)"
          >
            <rect width={0.08} height={0.35} fill={color} fillOpacity={0.6} />
          </pattern>
        )}
      </defs>
      <path d={d} fill={color} fillOpacity={effect ? 0.12 : 0.16} />
      <path
        className="tt-area-effect"
        d={d}
        fill={`url(#${fill})`}
        fillOpacity={effect ? (preview ? 0.4 : 0.5) : 1}
      />
      {/* A dark halo under the outline and the counted squares, so both read over any floor. */}
      <path d={d} fill="none" stroke="#0a0806" strokeOpacity={0.7} strokeWidth={0.15} />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={0.07}
        strokeDasharray={preview ? '0.25 0.15' : undefined}
      />
      {cells.map(([x, y]) => {
        const tick = `M ${x + 0.1} ${y + 0.28} V ${y + 0.1} H ${x + 0.28} M ${x + 0.72} ${y + 0.9} H ${x + 0.9} V ${y + 0.72}`
        return (
          <g key={`${x}:${y}`} fill="none">
            <path d={tick} stroke="#0a0806" strokeOpacity={0.75} strokeWidth={0.11} />
            <path d={tick} stroke={color} strokeWidth={0.05} />
          </g>
        )
      })}
      {selected && chosenRing((className) => <path d={d} className={className} />)}
    </g>
  )
}

/** The ring of what is chosen: gold over a dark line, so it reads on a light ground and on a dark one. */
const chosenRing = (draw: (className: string) => ReactNode) => (
  <>
    {draw('tt-sel-halo')}
    {draw('tt-sel')}
  </>
)

/** The turned footprint's own proportions: the drawing keeps the prop's size before the turn. */
const drawnSize = (item: ItemOf<'prop'>): [number, number] =>
  item.rotation % 180 !== 0 ? [item.h, item.w] : [item.w, item.h]

/**
 * RYT-066: whether a painted map's prop pictures may show. They are decoded first, so on the table's
 * first load the props appear together (up to 1.5 s) instead of one by one; afterwards new pictures
 * simply load.
 */
function usePropArt(painted: boolean, items: readonly Item[], leaf: string | null) {
  const urls = useMemo(() => {
    const set = new Set<string>()
    if (leaf && items.some((item) => item.kind === 'door')) set.add(leaf)
    for (const item of items) {
      if (item.kind !== 'prop' || (!painted && hasDrawing(item.data.prop))) continue
      const [w, h] = drawnSize(item)
      const sprite = propSprite(item.data.prop, w, h, variantOf(item.id))
      if (sprite?.picture) set.add(sprite.url)
    }
    return [...set]
  }, [painted, items, leaf])
  const [shown, setShown] = useState(() => picturesReady(urls))
  useEffect(() => {
    if (shown) return
    let live = true
    void decodePictures(urls).then(() => {
      if (live) setShown(true)
    })
    return () => {
      live = false
    }
  }, [shown, urls])
  return shown
}

function PropShape({
  item,
  mode,
  painted,
  ink,
  shown,
  selected,
  onPointerDown,
  onKeyDown,
  onActivate,
}: {
  item: ItemOf<'prop'>
  mode: BoardMode
  painted: boolean
  /** The ink filter's id on ink maps, for props that only have a picture. */
  ink?: string
  shown: boolean
  selected: boolean
  onPointerDown?: BoardProps['onItemPointerDown']
  onKeyDown?: BoardProps['onItemKeyDown']
  onActivate?: BoardProps['onItemActivate']
}) {
  const { t } = useTranslation()
  const interactive = mode === 'dm'
  const label = [
    t('tabletop.prop.itemLabel', {
      name: t(`tabletop.prop.${item.data.prop}` as never, { defaultValue: item.data.prop }),
    }),
    item.hidden ? t('tabletop.token.hidden') : '',
    item.locked ? t('tabletop.token.locked') : '',
  ]
    .filter(Boolean)
    .join(', ')
  const cx = item.w / 2
  const cy = item.h / 2
  // The footprint (w × h) is already turned; the drawing keeps the prop's own proportions.
  const [dw, dh] = drawnSize(item)
  // A picture that fails to load falls back to the sprite Rytta draws (for that picture only).
  const [failed, setFailed] = useState<string | null>(null)
  const variant = variantOf(item.id)
  const printed = !painted && !hasDrawing(item.data.prop)
  const chosen = painted || printed ? propSprite(item.data.prop, dw, dh, variant) : null
  const sprite =
    chosen?.picture && chosen.url === failed ? drawnSprite(item.data.prop, dw, dh, variant) : chosen
  // Mirrored or turned a quarter inside its box, about the box's middle (pictures only).
  const inner = [
    sprite?.turn ? `rotate(${sprite.turn} ${dw / 2} ${dh / 2})` : '',
    sprite?.flip ? `translate(${dw} 0) scale(-1 1)` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <g
      className={`tt-prop ${mode === 'dm' && item.hidden ? 'is-hidden' : ''}`}
      transform={`translate(${item.x} ${item.y})`}
      data-item={item.id}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? -1 : undefined}
      aria-label={interactive ? label : undefined}
      onPointerDown={onPointerDown ? (e) => onPointerDown(item, e) : undefined}
      onKeyDown={onKeyDown ? (e) => onKeyDown(item, e) : undefined}
      onClick={onActivate ? (e) => e.detail === 0 && onActivate(item) : undefined}
    >
      {/* The hit rect below is the target; a light's halo reaches past it without catching taps. */}
      <g
        transform={
          item.rotation
            ? `rotate(${item.rotation} ${cx} ${cy}) translate(${cx - dw / 2} ${cy - dh / 2})`
            : undefined
        }
        opacity={mode === 'dm' && item.hidden ? 0.45 : 1}
      >
        {sprite ? (
          <image
            className="tt-prop-art"
            // Drawn sprites wait with the pictures, so a mixed map's props all appear at once.
            data-shown={shown}
            href={sprite.url}
            x={-sprite.pad}
            y={-sprite.pad}
            width={dw + sprite.pad * 2}
            height={dh + sprite.pad * 2}
            transform={inner || undefined}
            filter={printed && ink ? `url(#${ink})` : undefined}
            pointerEvents="none"
            onError={sprite.picture ? () => setFailed(sprite.url) : undefined}
          />
        ) : (
          <PropDrawing prop={item.data.prop} w={dw} h={dh} />
        )}
      </g>
      {mode === 'dm' && item.hidden && (
        <rect
          x={0.04}
          y={0.04}
          width={item.w - 0.08}
          height={item.h - 0.08}
          fill="none"
          stroke="var(--app-focus)"
          strokeWidth={0.03}
          strokeDasharray="0.1 0.08"
        />
      )}
      {selected &&
        chosenRing((className) => (
          <rect
            x={-0.04}
            y={-0.04}
            width={item.w + 0.08}
            height={item.h + 0.08}
            className={className}
            rx={0.06}
          />
        ))}
      <rect className="tt-hit" x={0} y={0} width={item.w} height={item.h} fill="transparent" />
    </g>
  )
}

/** A door's sign: upright on any wall, and never too small to read (tabletop.css). */
function DoorSign({
  x = 0,
  turn,
  secret = false,
  locked = false,
}: {
  x?: number
  turn: number
  secret?: boolean
  locked?: boolean
}) {
  const shackle = 'M -0.045 -0.04 V -0.09 A 0.045 0.045 0 0 1 0.045 -0.09 V -0.04'
  // Secret and locked: the S and its padlock side by side.
  const apart = secret && locked ? 0.1 : 0
  return (
    <g transform={`translate(${x} 0) rotate(${turn})`} pointerEvents="none">
      <g className="tt-door-sign">
        {secret && (
          <text
            x={-apart}
            y={0.07}
            textAnchor="middle"
            fontSize={0.22}
            fontWeight={700}
            fill="var(--app-focus)"
            stroke="#140f0b"
            strokeWidth={0.05}
            paintOrder="stroke"
            className="tt-door-mark"
          >
            S
          </text>
        )}
        {locked && (
          <g className="tt-door-lock" transform={`translate(${apart} 0)`}>
            <path d={shackle} fill="none" stroke="#1c130b" strokeWidth={0.07} />
            <rect
              x={-0.085}
              y={-0.05}
              width={0.17}
              height={0.145}
              rx={0.022}
              fill="#e0b655"
              stroke="#1c130b"
              strokeWidth={0.026}
            />
            <path d={shackle} fill="none" stroke="#e0b655" strokeWidth={0.03} />
            <path
              d="M 0 0.005 V 0.045"
              stroke="#1c130b"
              strokeWidth={0.032}
              strokeLinecap="round"
            />
          </g>
        )}
      </g>
    </g>
  )
}

/**
 * A door from above, inside the wall it closes (RYT-283): the threshold, two jambs as deep as the wall in
 * its own shade, and the painted leaf of its place (RYT-284; drawn in oak on ink maps, or when the picture
 * fails). Open, the leaf stands into the room, never over the passage.
 */
function DoorShape({
  item,
  mode,
  painted,
  leafUrl,
  jambs,
  shown,
  marker,
  sits,
  selected,
  onPointerDown,
  onKeyDown,
  onActivate,
}: {
  item: ItemOf<'door'>
  mode: BoardMode
  painted: boolean
  /** The painted leaf, or null where doors are drawn. */
  leafUrl: string | null
  /** The colour of its jambs. */
  jambs: string
  shown: boolean
  marker: boolean
  /** How far into the wall it stands (domain/geometry.ts). */
  sits: number
  selected: boolean
  onPointerDown?: BoardProps['onItemPointerDown']
  onKeyDown?: BoardProps['onItemKeyDown']
  onActivate?: BoardProps['onItemActivate']
}) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState<string | null>(null)
  const length = item.w
  const state = item.data.state
  const secret = mode === 'dm' && item.data.secret
  const interactive = mode === 'dm'
  const label = t('tabletop.door.label', {
    state: t(`tabletop.door.${state}`),
    secret: secret ? t('tabletop.door.secretNote') : '',
  })
  // Marked doors (uploaded maps) are the DM's handles only; the table sees the picture's door.
  if (marker && mode !== 'dm') return null
  const upright = item.rotation % 180 !== 0
  // A quarter turn carries the drawing's own "down" to the left: the wall is on the other side then.
  const deep = (upright ? -sits : sits) * (item.rotation >= 180 ? -1 : 1)
  // The leaf opens away from the wall: up in the drawing unless the wall is there.
  const swing = deep < 0 ? 1 : -1
  const half = length / 2
  const jamb = 0.09
  // From a square and a half on, a door has two leaves that meet in the middle.
  const hinges = length >= 1.5 ? [-1, 1] : [-1]
  const leaf = (length - jamb * 2) / hinges.length
  const thin = painted ? 0.2 : 0.16
  const wood = painted ? '#754e2e' : '#a06c3c'
  const dark = '#1c130b'
  /** The oak leaf along x from its hinge, seen from above. */
  const oak = (
    <>
      {painted && (
        <rect
          x={0}
          y={-thin / 2 + 0.05}
          width={leaf}
          height={thin}
          rx={0.02}
          fill="#000"
          opacity={0.35}
        />
      )}
      <rect
        x={0}
        y={-thin / 2}
        width={leaf}
        height={thin}
        rx={0.02}
        fill={wood}
        stroke={dark}
        strokeWidth={0.03}
      />
      {/* The edge that catches the light, the joints of the planks and two iron straps. */}
      <path
        d={`M 0.03 ${-thin / 2 + 0.035} H ${leaf - 0.03}`}
        stroke="#fff"
        strokeOpacity={painted ? 0.16 : 0.28}
        strokeWidth={0.025}
      />
      <path
        d={`M 0.03 ${-thin / 6} H ${leaf - 0.03} M 0.03 ${thin / 5} H ${leaf - 0.03}`}
        stroke={dark}
        strokeOpacity={0.55}
        strokeWidth={0.014}
      />
      {[0.17, 0.83].map((k) => (
        <rect
          key={k}
          x={leaf * k - 0.03}
          y={-thin / 2 - 0.012}
          width={0.06}
          height={thin + 0.024}
          fill={painted ? '#35322f' : dark}
          stroke={dark}
          strokeWidth={0.012}
        />
      ))}
    </>
  )
  return (
    <g
      className={`tt-door is-${state} ${secret ? 'is-secret' : ''}`}
      transform={`translate(${item.x} ${item.y}) rotate(${item.rotation}) translate(0 ${deep})`}
      data-item={item.id}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? -1 : undefined}
      aria-label={interactive ? label : undefined}
      onPointerDown={onPointerDown ? (e) => onPointerDown(item, e) : undefined}
      onKeyDown={onKeyDown ? (e) => onKeyDown(item, e) : undefined}
      onClick={onActivate ? (e) => e.detail === 0 && onActivate(item) : undefined}
    >
      <rect
        className="tt-hit"
        x={-half}
        y={-0.35}
        style={{
          x: `min(${-half}px, calc(-0.344px / var(--tt-z, 1)))`,
          y: `min(-0.35px, calc(-0.344px / var(--tt-z, 1)))`,
          width: `max(${length}px, calc(0.688px / var(--tt-z, 1)))`,
          height: `max(0.7px, calc(0.688px / var(--tt-z, 1)))`,
        }}
        width={length}
        height={0.7}
        fill="transparent"
      />
      {!marker && !secret && painted && (
        <g className="tt-door-frame">
          {/* The threshold: the floor in the shade of the wall it goes through. */}
          <rect x={-half} y={-0.18} width={length} height={0.36} fill="#0d0a08" opacity={0.42} />
          {[-1, 1].map((side) => (
            // The wall's own stone shows through: a jamb is its cut end, not another material.
            <g key={side}>
              <rect
                x={side < 0 ? -half - 0.03 : half - jamb}
                y={-0.19}
                width={jamb + 0.03}
                height={0.38}
                fill={jambs}
              />
              {/* Lit a little, so a dark wall's jambs still stand out of the threshold. */}
              <rect
                x={side < 0 ? -half - 0.03 : half - jamb}
                y={-0.19}
                width={jamb + 0.03}
                height={0.38}
                fill="#fff"
                opacity={0.14}
              />
              <path
                d={`M ${side * (half - jamb)} -0.19 V 0.19`}
                stroke={dark}
                strokeWidth={0.035}
              />
            </g>
          ))}
        </g>
      )}
      {marker && (
        // The DM's handle on an uploaded door: a dashed outline over the picture's own door.
        <rect
          className="tt-door-marker"
          x={-half}
          y={-0.16}
          width={length}
          height={0.32}
          rx={0.06}
          fill="rgba(237, 161, 69, 0.12)"
          stroke="var(--app-focus)"
          strokeWidth={0.04}
          strokeDasharray="0.12 0.08"
        />
      )}
      {secret ? (
        <rect
          x={-half + 0.04}
          y={-0.17}
          width={length - 0.08}
          height={0.34}
          rx={0.03}
          fill="none"
          stroke="var(--tt-gold)"
          strokeWidth={0.04}
          strokeDasharray="0.1 0.07"
        />
      ) : (
        (!marker || state === 'open') && (
          <>
            {hinges.map((side) => (
              <g key={side} transform={`translate(${side * (half - jamb)} 0) scale(${-side} 1)`}>
                <g
                  className="tt-door-leaf"
                  transform={`rotate(${state === 'open' ? swing * 82 : 0})`}
                >
                  {leafUrl && leafUrl !== failed ? (
                    <DoorLeaf
                      url={leafUrl}
                      length={leaf}
                      shown={shown}
                      onError={() => setFailed(leafUrl)}
                    />
                  ) : (
                    oak
                  )}
                </g>
              </g>
            ))}
            {state === 'locked' && (
              <DoorSign
                locked
                x={hinges.length > 1 ? 0 : -half + jamb + leaf * 0.62}
                turn={-item.rotation}
              />
            )}
          </>
        )
      )}
      {(secret || (marker && state === 'locked')) && (
        <DoorSign secret={secret} locked={state === 'locked'} turn={-item.rotation} />
      )}
      {selected &&
        chosenRing((className) => (
          <rect
            x={-half - 0.06}
            y={-0.26}
            width={length + 0.12}
            height={0.52}
            rx={0.08}
            className={className}
          />
        ))}
    </g>
  )
}

function PinShape({
  item,
  selected,
  onPointerDown,
  onKeyDown,
  onActivate,
}: {
  item: ItemOf<'note'> | ItemOf<'event'>
  selected: boolean
  onPointerDown?: BoardProps['onItemPointerDown']
  onKeyDown?: BoardProps['onItemKeyDown']
  onActivate?: BoardProps['onItemActivate']
}) {
  const { t } = useTranslation()
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  const fired = item.kind === 'event' && item.data.fired
  const label =
    item.kind === 'note'
      ? t('tabletop.pin.note', { name: item.label ?? t('tabletop.note.untitled') })
      : t(fired ? 'tabletop.pin.eventFired' : 'tabletop.pin.event', {
          name: item.label ?? t('tabletop.event.untitled'),
        })
  return (
    <g
      className={`tt-pin is-${item.kind} ${fired ? 'is-fired' : ''}`}
      transform={`translate(${cx} ${cy})`}
      role="button"
      tabIndex={-1}
      aria-label={label}
      data-item={item.id}
      onPointerDown={onPointerDown ? (e) => onPointerDown(item, e) : undefined}
      onKeyDown={onKeyDown ? (e) => onKeyDown(item, e) : undefined}
      onClick={onActivate ? (e) => e.detail === 0 && onActivate(item) : undefined}
    >
      <circle r={0.42} className="tt-pin-disc" />
      {item.kind === 'note' ? (
        <path
          d="M -0.17 -0.22 H 0.08 L 0.18 -0.12 V 0.22 H -0.17 Z M 0.08 -0.22 V -0.12 H 0.18 M -0.1 -0.04 H 0.1 M -0.1 0.06 H 0.1"
          className="tt-pin-glyph"
        />
      ) : (
        <path
          d="M 0 -0.24 L 0.07 -0.07 L 0.24 -0.07 L 0.1 0.04 L 0.16 0.22 L 0 0.11 L -0.16 0.22 L -0.1 0.04 L -0.24 -0.07 L -0.07 -0.07 Z"
          className="tt-pin-glyph"
        />
      )}
      {fired && <path d="M -0.3 0.3 L 0.3 -0.3" className="tt-pin-strike" />}
      {selected && chosenRing((className) => <circle r={0.52} className={className} />)}
    </g>
  )
}

/** The plate under a token. On the phone map the trailing number stays outside the ellipsis. */
function TokenName({ name, split }: { name: string; split: boolean }) {
  const { head, tail } = split ? splitTrailingNumber(name) : { head: name, tail: '' }
  return (
    <span className={`tt-token-name${tail ? ' is-split' : ''}`}>
      {tail ? (
        <>
          <span className="tt-token-name-head">{head}</span>
          <span className="tt-token-name-tail">{tail}</span>
        </>
      ) : (
        name
      )}
    </span>
  )
}

function MapToken({
  item,
  mode,
  combatant,
  portrait,
  selected,
  dragging,
  phone,
  crowded,
  mini,
  onPointerDown,
  onKeyDown,
  onActivate,
}: {
  item: ItemOf<'token'>
  mode: BoardMode
  combatant?: Combatant
  portrait: string | null
  selected: boolean
  dragging: boolean
  phone?: boolean
  crowded: boolean
  mini: Miniatures
  onPointerDown?: BoardProps['onItemPointerDown']
  onKeyDown?: BoardProps['onItemKeyDown']
  onActivate?: BoardProps['onItemActivate']
}) {
  const classEmblem = useClassEmblemOf()
  const { t } = useTranslation()
  const name = combatant?.name ?? item.label ?? t('tabletop.token.untitled')
  const size = Math.max(item.w, item.h)
  const px = size * U
  const side = combatant ? (combatant.kind === 'lair' ? 'lair' : combatant.side) : null
  const srd = combatant?.srd_id ?? item.data.srd_id
  // Players see a creature's picture only while it has no public alias (RYT-172: also its pack's).
  const showArt = Boolean(srd) && !(mode !== 'dm' && combatant?.public_name)
  const packPath = usePackImagePath('creature', srd)
  const defeated = combatant?.defeated || combatant?.hp_band === 'down'
  /** What tells it from the others of its kind; the phone map keeps it whole in the plate. */
  const number = phone ? '' : splitTrailingNumber(name).tail.trim()
  const active = combatant?.is_active ?? false
  const ours = combatant ? combatant.side !== 'enemy' && !srd : Boolean(item.character_id)
  const isMini = mini === 'all' || (mini === 'party' && ours)
  // The DM reads exact health as a tube; the table and the phones, the state they read in the fight.
  const band = combatant && !defeated ? healthBand(combatant) : null
  const conditions = combatant?.conditions ?? []
  const style = {
    left: item.x * U,
    top: item.y * U,
    width: item.w * U,
    height: item.h * U,
    '--tt-token-color': tokenColorValues[item.data.color ?? 'amber'],
  } as React.CSSProperties
  const status = [
    active ? t('tabletop.token.active') : '',
    defeated ? t('tabletop.token.defeated') : '',
    combatant?.hp_band && combatant.hp_band !== 'unknown' && !defeated
      ? t(`combat.hp.${combatant.hp_band}`)
      : '',
    ...conditions.map((key) => t(`srd.condition.${key}`)),
    mode === 'dm' && item.hidden ? t('tabletop.token.hidden') : '',
  ]
    .filter(Boolean)
    .join(', ')
  const body = (
    <>
      {mode !== 'dm' && band && <BandRing band={band} />}
      {isMini ? (
        <span className="tt-mini-base" data-side={side ?? undefined} aria-hidden="true" />
      ) : side ? (
        <Token
          name={name}
          side={side}
          imageKind={combatant!.kind === 'character' ? 'character' : 'creature'}
          path={combatant!.image_path ?? (showArt ? packPath : null)}
          art={showArt && srd ? creatureArtUrl(srd, 'thumb') : null}
          size={Math.round(px * 0.9)}
          active={active}
          defeated={defeated}
          hidden={mode === 'dm' && (item.hidden || combatant?.hidden)}
          emblem={combatant!.kind === 'character' ? classEmblem(combatant!.class_key)?.thumb : null}
        />
      ) : portrait && item.character_id ? (
        <Token
          name={name}
          side="party"
          imageKind="character"
          path={portrait}
          art={null}
          size={Math.round(px * 0.9)}
          active={false}
          defeated={false}
          hidden={mode === 'dm' && item.hidden}
        />
      ) : (
        <span className="tt-free-token" aria-hidden="true">
          {initials(name)}
        </span>
      )}
      {mode === 'dm' && combatant && !defeated && (
        <span className="tt-token-hp">
          <CombatantTube combatant={combatant} size="row" />
        </span>
      )}
      {conditions.length > 0 && !defeated && (
        <span className="tt-token-states" aria-hidden="true">
          {conditions.slice(0, 3).map((key) => {
            const Glyph = conditionGlyphs[key]
            return <Glyph key={key} size={16} />
          })}
        </span>
      )}
      {defeated && <SkullGlyph className="tt-token-mark" aria-hidden="true" />}
      {mode === 'dm' && item.hidden && <EyeOff className="tt-token-hidden" aria-hidden="true" />}
      {mode === 'dm' && item.locked && <Lock className="tt-token-lock" aria-hidden="true" />}
      <TokenName name={name} split={phone === true} />
      {number && (
        <span className="tt-token-number" aria-hidden="true">
          {number}
        </span>
      )}
    </>
  )
  const className = [
    'tt-token',
    active ? 'is-active' : '',
    defeated ? 'is-defeated' : '',
    selected ? 'is-selected' : '',
    dragging ? 'is-dragging' : '',
    isMini ? 'is-mini' : '',
    number ? 'has-number' : '',
    mode === 'dm' && item.hidden ? 'is-hidden' : '',
  ].join(' ')
  if (mode !== 'dm')
    return (
      <div
        className={className}
        style={style}
        data-item={item.id}
        data-crowded={crowded || undefined}
      >
        {body}
      </div>
    )
  return (
    <button
      type="button"
      className={className}
      style={style}
      data-item={item.id}
      data-crowded={crowded || undefined}
      tabIndex={-1}
      aria-label={status ? `${name}, ${status}` : name}
      aria-pressed={selected}
      onPointerDown={onPointerDown ? (e) => onPointerDown(item, e) : undefined}
      onKeyDown={onKeyDown ? (e) => onKeyDown(item, e) : undefined}
      onClick={onActivate ? (e) => e.detail === 0 && onActivate(item) : undefined}
    >
      {body}
    </button>
  )
}

/** How much of the ring each state keeps, so it is told without its colour. */
const bandShare: Partial<Record<HpBand, number>> = {
  unhurt: 1,
  wounded: 0.75,
  bloodied: 0.5,
  critical: 0.25,
}

/** RYT-283: the state a creature is in, as a ring around its token that empties with it. */
function BandRing({ band }: { band: HpBand }) {
  const share = bandShare[band]
  if (!share) return null
  const round = 2 * Math.PI * 46
  return (
    <svg className="tt-band" data-band={band} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx={50} cy={50} r={46} className="tt-band-bed" />
      <circle
        cx={50}
        cy={50}
        r={46}
        className="tt-band-left"
        strokeDasharray={`${round * share} ${round}`}
        transform="rotate(-90 50 50)"
      />
    </svg>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')

/** How far past its squares a revealed room shows: its walls. */
const roomMargin = 0.4

function fogShape(op: FogOp, index: number) {
  const fill = op.mode === 'reveal' ? 'black' : 'white'
  switch (op.shape) {
    case 'rect':
      return <rect key={index} x={op.x} y={op.y} width={op.w} height={op.h} fill={fill} />
    case 'circle':
      return <path key={index} d={circlePath(op.x, op.y, op.r)} fill={fill} />
    case 'rects':
      // A room's squares, grown by 0.4 of a square so its walls show with it (RYT-068: walls are
      // painted just outside the floor; the neighbour beyond a wall stays hidden).
      return (
        <g
          key={index}
          fill={fill}
          stroke={fill}
          strokeWidth={roomMargin * 2}
          strokeLinejoin="miter"
        >
          {op.rects.map(([x, y, w, h], i) => (
            <rect key={i} x={x} y={y} width={w} height={h} />
          ))}
        </g>
      )
    case 'brush':
      return op.points.length === 1 ? (
        <path key={index} d={circlePath(op.points[0]![0], op.points[0]![1], op.r)} fill={fill} />
      ) : (
        <polyline
          key={index}
          points={op.points.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="none"
          stroke={fill}
          strokeWidth={op.r * 2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
  }
}

export function FogLayer({
  scene,
  fog,
  opaque,
  revealed = [],
}: {
  scene: Pick<Scene, 'cols' | 'rows'>
  fog: Fog
  revealed?: readonly number[]
  opaque: boolean
}) {
  const id = useId().replace(/:/g, '')
  // The DM reads the map through a plain veil; the mist is for the table and the phones.
  const mist = opaque ? mistTile() : null
  return (
    <svg
      className={`tt-fog ${opaque ? 'is-opaque' : ''}`}
      viewBox={`0 0 ${scene.cols} ${scene.rows}`}
      width={scene.cols * U}
      height={scene.rows * U}
      aria-hidden="true"
    >
      <defs>
        {opaque && (
          <filter id={`${id}-soft`} x="-5%" y="-5%" width="110%" height="110%">
            <feGaussianBlur stdDeviation={0.18} />
          </filter>
        )}
        <mask
          id={`${id}-mask`}
          maskUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={scene.cols}
          height={scene.rows}
        >
          <g filter={opaque ? `url(#${id}-soft)` : undefined}>
            <rect
              x={-1}
              y={-1}
              width={scene.cols + 2}
              height={scene.rows + 2}
              fill={fog.base === 'hidden' ? 'white' : 'black'}
            />
            {fog.ops.map(fogShape)}
            {/* A room hidden again grows into a revealed neighbour by the margin: those rooms are
                revealed once more with their margin (the shared wall shows), then the rooms
                still hidden are covered again on their own squares. */}
            {stillRevealed(fog.ops).map((op, i) => (
              <g
                key={`again-${i}`}
                fill="black"
                stroke="black"
                strokeWidth={roomMargin * 2}
                strokeLinejoin="miter"
              >
                {op.rects.map(([x, y, w, h], k) => (
                  <rect key={k} x={x} y={y} width={w} height={h} />
                ))}
              </g>
            ))}
            {stillRevealed(fog.ops).length > 0 &&
              stillHidden(fog.ops).map((op, i) => (
                <g key={`still-${i}`} fill="white">
                  {op.rects.map(([x, y, w, h], k) => (
                    <rect key={k} x={x} y={y} width={w} height={h} />
                  ))}
                </g>
              ))}
            <path d={cellMaskPath(revealed, scene.cols, scene.rows)} fill="black" />
          </g>
        </mask>
        {mist && (
          <pattern
            id={`${id}-mist`}
            width={mistSquares}
            height={mistSquares}
            patternUnits="userSpaceOnUse"
          >
            <image
              href={mist}
              width={mistSquares}
              height={mistSquares}
              preserveAspectRatio="none"
            />
          </pattern>
        )}
      </defs>
      {/* Under the mist, always the night: what is covered stays covered if the picture is not there. */}
      {opaque && (
        <rect width={scene.cols} height={scene.rows} fill="#0f0e10" mask={`url(#${id}-mask)`} />
      )}
      <rect
        width={scene.cols}
        height={scene.rows}
        className={opaque ? undefined : 'tt-veil'}
        fill={mist ? `url(#${id}-mist)` : '#0f0e10'}
        mask={`url(#${id}-mask)`}
      />
    </svg>
  )
}

function LightingLayer({ scene, opaque }: { scene: Scene; opaque: boolean }) {
  const id = `light${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const v = scene.visibility!
  return (
    <svg
      className="tt-fog tt-lighting"
      viewBox={`0 0 ${scene.cols} ${scene.rows}`}
      width={scene.cols * U}
      height={scene.rows * U}
      aria-hidden="true"
    >
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={scene.cols} height={scene.rows}>
          <rect width={scene.cols} height={scene.rows} fill="white" />
          <path d={cellMaskPath(v.lit, scene.cols, scene.rows)} fill="#777" />
          <path d={cellMaskPath(v.bright, scene.cols, scene.rows)} fill="black" />
        </mask>
      </defs>
      <rect
        width={scene.cols}
        height={scene.rows}
        fill="#080a12"
        opacity={opaque ? 0.82 : 0.35}
        mask={`url(#${id})`}
      />
    </svg>
  )
}
